from collections import Counter
from datetime import date
from typing import Any

from app.db.models import ValueChainInboxItem
from app.engine.readiness import ReadinessResult


def reconcile_inbox(
    inbox_items: list[ValueChainInboxItem],
    dec_readiness: ReadinessResult,
    jan_readiness: ReadinessResult,
) -> dict[str, Any]:
    """Compare engine-detected blockers (Dec 15+ and Jan) against the 518-row value_chain_inbox.csv."""
    inbox_keys: dict[tuple[str, str, str, date], ValueChainInboxItem] = {}
    for item in inbox_items:
        inbox_keys[(item.so_id, item.fg_code, item.rm_code, item.build_date)] = item

    engine_blockers: dict[tuple[str, str, str, date], dict[str, Any]] = {}
    for res in (dec_readiness, jan_readiness):
        for line in res.line_results:
            if line.is_past or line.expected_units >= line.planned_qty - 1e-6:
                continue
            for p in line.parts:
                if not p.limiting_factor and p.stage in ("In stock", "Kanban weekly stock"):
                    continue
                if p.stage in ("In stock", "Kanban weekly stock"):
                    continue
                if p.usable_now is not None and p.usable_now >= p.required_qty - 1e-6 and line.bom_approved:
                    continue
                key = (line.so_id, line.fg_code, p.rm_code, line.build_date)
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

    # Analyze differences
    stage_matches = sum(
        1
        for k in matched_keys
        if inbox_keys[k].stage == engine_blockers[k]["stage"]
    )
    inbox_only_stages = Counter(inbox_keys[k].stage for k in inbox_only_keys)
    engine_only_stages = Counter(engine_blockers[k]["stage"] for k in engine_only_keys)

    return {
        "inbox_total": len(inbox_items),
        "inbox_unique_keys": len(inbox_keys),
        "engine_blockers_total": len(engine_blockers),
        "matched_count": len(matched_keys),
        "exact_stage_match_count": stage_matches,
        "inbox_only_count": len(inbox_only_keys),
        "engine_only_count": len(engine_only_keys),
        "inbox_only_by_stage": dict(inbox_only_stages),
        "engine_only_by_stage": dict(engine_only_stages),
        "explanation": (
            f"Matched {len(matched_keys)} of {len(inbox_keys)} inbox (SO, FG, RM, build_date) rows directly to active engine shortages. "
            f"Inbox-only rows ({len(inbox_only_keys)}) are primarily 'Received, short' / 'In quality check' warnings where free-stock reallocation or incoming POs cover the line in the engine, "
            f"whereas Engine-only rows ({len(engine_only_keys)}) arise when earlier orders consume shared free stock first, exposing downstream shortages not yet flagged in the static ERP inbox."
        ),
        "sample_matched": [
            {
                "so_id": k[0],
                "fg_code": k[1],
                "rm_code": k[2],
                "build_date": k[3].isoformat(),
                "inbox_stage": inbox_keys[k].stage,
                "engine_stage": engine_blockers[k]["stage"],
            }
            for k in sorted(matched_keys)[:8]
        ],
        "sample_inbox_only": [
            {
                "so_id": k[0],
                "fg_code": k[1],
                "rm_code": k[2],
                "build_date": k[3].isoformat(),
                "inbox_stage": inbox_keys[k].stage,
                "root_cause": inbox_keys[k].root_cause,
            }
            for k in sorted(inbox_only_keys)[:8]
        ],
        "sample_engine_only": [
            engine_blockers[k] for k in sorted(engine_only_keys)[:8]
        ],
    }
