from collections import Counter
from typing import Any

from app.db.models import ValueChainInboxItem
from app.engine.readiness import ReadinessResult

INBOX_STAGE_ORDER: tuple[str, ...] = (
    "BOM not approved",
    "PO not raised",
    "PO awaiting approval",
    "PO raised (with supplier)",
    "Partly received",
    "In quality check",
    "Received short",
)
_STAGE_RANK = {s: idx for idx, s in enumerate(INBOX_STAGE_ORDER)}


def normalize_inbox_stage(stage: str) -> str:
    """Normalize CSV/legacy inbox stage variants to the canonical 7-stage funnel labels."""
    s = (stage or "").strip()
    if s.lower() in ("received, short", "received short"):
        return "Received short"
    return s


def order_stage_counts(counts: dict[str, int]) -> dict[str, int]:
    """Return stage counts ordered strictly by INBOX_STAGE_ORDER."""
    ordered: dict[str, int] = {}
    for st in INBOX_STAGE_ORDER:
        if counts.get(st, 0) > 0:
            ordered[st] = counts[st]
    for st in sorted(k for k in counts if k not in _STAGE_RANK):
        if counts[st] > 0:
            ordered[st] = counts[st]
    return ordered


def reconcile_inbox(
    inbox_items: list[ValueChainInboxItem],
    dec_readiness: ReadinessResult,
    jan_readiness: ReadinessResult,
) -> dict[str, Any]:
    """Compare engine-detected shortages at as_of=2026-12-15 against the 518-row 15 Dec inbox export at (so_id, fg_code, rm_code) granularity."""
    inbox_keys: dict[tuple[str, str, str], ValueChainInboxItem] = {
        (item.so_id, item.fg_code, item.rm_code): item for item in inbox_items
    }

    engine_blockers: dict[tuple[str, str, str], dict[str, Any]] = {}
    for res in (dec_readiness, jan_readiness):
        for line in res.line_results:
            if line.is_past or line.expected_units >= line.planned_qty - 1e-6:
                continue
            for p in line.parts:
                if p.stage in ("In stock", "Kanban weekly stock"):
                    continue
                if p.usable_now is not None and p.usable_now >= p.required_qty - 1e-6 and line.bom_approved:
                    continue
                key = (line.so_id, line.fg_code, p.rm_code)
                if key not in engine_blockers:
                    engine_blockers[key] = {
                        "so_id": line.so_id,
                        "fg_code": line.fg_code,
                        "rm_code": p.rm_code,
                        "build_date": line.build_date.isoformat(),
                        "stage": p.stage,
                        "owner": p.owner,
                        "reason": p.reason,
                    }

    matched_keys = set(inbox_keys.keys()) & set(engine_blockers.keys())
    inbox_only_keys = set(inbox_keys.keys()) - set(engine_blockers.keys())
    engine_only_keys = set(engine_blockers.keys()) - set(inbox_keys.keys())

    stage_matches = sum(
        1 for k in matched_keys if normalize_inbox_stage(inbox_keys[k].stage) == normalize_inbox_stage(engine_blockers[k]["stage"])
    )
    inbox_only_stages = Counter(normalize_inbox_stage(inbox_keys[k].stage) for k in inbox_only_keys)
    engine_only_stages = Counter(normalize_inbox_stage(engine_blockers[k]["stage"]) for k in engine_only_keys)

    return {
        "export_date": "2026-12-15",
        "inbox_total": len(inbox_items),
        "inbox_unique_keys": len(inbox_keys),
        "engine_blockers_total": len(engine_blockers),
        "matched_count": len(matched_keys),
        "exact_stage_match_count": stage_matches,
        "inbox_only_count": len(inbox_only_keys),
        "engine_only_count": len(engine_only_keys),
        "inbox_only_by_stage": order_stage_counts(dict(inbox_only_stages)),
        "engine_only_by_stage": order_stage_counts(dict(engine_only_stages)),
        "explanation": (
            f"Matched {len(matched_keys)} of {len(inbox_keys)} inbox (SO, FG, RM) rows directly to active engine shortages as of 15 Dec 2026. "
            f"Inbox-only ({len(inbox_only_keys)}) are mostly 'Received short' historical rejects already offset by free stock or other POs; "
            f"Engine-only ({len(engine_only_keys)}) are pending BOM lines and downstream stock-allocation shortages not yet listed in the static export."
        ),
        "sample_matched": [
            {
                "so_id": k[0],
                "fg_code": k[1],
                "rm_code": k[2],
                "build_date": engine_blockers[k]["build_date"],
                "inbox_stage": normalize_inbox_stage(inbox_keys[k].stage),
                "engine_stage": normalize_inbox_stage(engine_blockers[k]["stage"]),
            }
            for k in sorted(matched_keys)[:8]
        ],
        "sample_inbox_only": [
            {
                "so_id": k[0],
                "fg_code": k[1],
                "rm_code": k[2],
                "build_date": inbox_keys[k].build_date.isoformat(),
                "inbox_stage": normalize_inbox_stage(inbox_keys[k].stage),
                "root_cause": inbox_keys[k].root_cause,
            }
            for k in sorted(inbox_only_keys)[:8]
        ],
        "sample_engine_only": [engine_blockers[k] for k in sorted(engine_only_keys)[:8]],
    }
