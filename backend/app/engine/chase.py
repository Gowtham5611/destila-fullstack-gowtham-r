from collections import defaultdict
from dataclasses import dataclass
from datetime import date
from typing import Any

from app.engine.readiness import LineEval, ReadinessResult, evaluate_readiness
from app.engine.types import EngineData, ScoreParameters, SimulationOverrides


@dataclass
class ChaseAction:
    action_id: str
    rank: int
    action_type: str
    title: str
    target_key: str
    rm_code: str | None
    rm_name: str | None
    po_id: str | None
    vendor_id: str | None
    vendor_name: str | None
    owner: str
    owner_role: str
    days_stuck: int
    earliest_build_date: date
    affected_orders_count: int
    affected_orders: list[str]
    units_unlocked: float
    readiness_points_unlocked: float
    value_unlocked_inr: float | None
    urgency_weight: float
    recoverability: float
    rank_score: float
    confidence: str
    why_ranked: str
    po_qty: float | None = None
    promised_date: date | None = None
    days_past_promise: int | None = None
    call_message: str = ""


RECOVERABILITY = {
    "Clear IQC": 0.95,
    "Approve PO": 0.90,
    "Approve BOM": 0.85,
    "Chase Vendor": 0.70,
    "Raise PO": 0.50,
}


def _action_confidence(action_type: str, vendor_history_count: int | None, recov: float) -> str:
    """Derive High/Medium/Low confidence strictly from pre-as_of vendor history and recoverability."""
    if action_type == "Approve BOM":
        return "High"
    if vendor_history_count is None:
        return "Low"
    if recov >= 0.85 and vendor_history_count >= 5:
        return "High"
    if recov >= 0.70 and vendor_history_count >= 3:
        return "Medium"
    return "Low"


def _owner_with_role(data: EngineData, owner_name: str, default_role: str) -> tuple[str, str]:
    for _, (name, _, role) in data.people.items():
        if name == owner_name:
            return name, role
    return owner_name, default_role


def _incremental_delta_for_lines(
    affected_lines: list[LineEval],
    action_type: str,
    target_key: str,
    global_pass_rate: float,
) -> tuple[float, float | None]:
    """Compute exact counterfactual (delta_units, delta_value_inr) on affected lines only."""
    delta_units = 0.0
    delta_val = 0.0
    saw_known_price = False

    for line in affected_lines:
        caps: list[float] = []
        for p in line.parts:
            avail = p.avail_stock_for_build + p.raw_incoming_expected
            if action_type in ("Approve PO", "Chase Vendor"):
                for dl in p.delta_links:
                    if dl["po_id"] == target_key:
                        avail += dl["raw_unrec"] * dl["pass_rate"] - dl["raw_unrec_exp"]
            elif action_type == "Clear IQC":
                for dl in p.delta_links:
                    if dl["po_id"] == target_key:
                        avail += dl["raw_iqc"] * dl["pass_rate"] - dl["raw_iqc_exp"]
            elif action_type == "Raise PO":
                if p.rm_code == target_key and p.raw_shortfall_after_po > 1e-6:
                    avail += p.raw_shortfall_after_po * global_pass_rate
            caps.append(min(line.planned_qty, float(int((avail + 1e-9) // p.qty_per_fg))))
        new_exp = min(caps) if caps else line.planned_qty
        du = new_exp - line.expected_units
        if du > 0:
            delta_units += du
            if line.unit_price_inr is not None:
                saw_known_price = True
                delta_val += du * line.unit_price_inr

    return round(delta_units, 2), (round(delta_val, 2) if saw_known_price else None)


def compute_chase_list(
    data: EngineData,
    base: ReadinessResult,
    params: ScoreParameters | None = None,
    base_overrides: SimulationOverrides | None = None,
) -> list[ChaseAction]:
    params = params or ScoreParameters()
    base_ov = base_overrides or SimulationOverrides()
    model = base.supplier_model
    base_exp = base.totals.expected_units
    base_planned = base.totals.planned_units
    base_risk_val = base.totals.value_at_risk_inr

    known_prices = [l.unit_price_inr for l in base.line_results if l.unit_price_inr is not None]
    median_price = sorted(known_prices)[len(known_prices) // 2] if known_prices else 6000.0

    candidates: dict[str, dict[str, Any]] = {}

    rec_min_grn_by_po: dict[str, date] = {}
    pol_to_po = {pl.po_line_id: pl.po_id for pl in data.purchase_order_lines}
    for r in data.receipts:
        if r.receipt_id not in data.quality_checks:
            pid = pol_to_po.get(r.po_line_id)
            if pid:
                if pid not in rec_min_grn_by_po or r.grn_date < rec_min_grn_by_po[pid]:
                    rec_min_grn_by_po[pid] = r.grn_date

    rm_buyer: dict[str, tuple[str, str]] = {}
    for pol in data.purchase_order_lines:
        po = data.purchase_orders.get(pol.po_id)
        if po and pol.rm_code not in rm_buyer:
            pinfo = data.people.get(po.buyer_id)
            rm_buyer[pol.rm_code] = (pinfo[0], pinfo[2]) if pinfo else ("Manish Gupta", "Purchase head")

    po_qty_map: dict[str, float] = defaultdict(float)
    po_prom_map: dict[str, date] = {}
    for pol in data.purchase_order_lines:
        po_qty_map[pol.po_id] += pol.qty
        if pol.po_id not in po_prom_map or pol.promised_date < po_prom_map[pol.po_id]:
            po_prom_map[pol.po_id] = pol.promised_date

    # Track affected lines per candidate id for fast incremental counterfactual evaluation
    lines_by_candidate: dict[str, dict[str, LineEval]] = defaultdict(dict)

    for line in base.line_results:
        if line.is_past or line.expected_units >= line.planned_qty - 1e-6:
            continue

        if not line.bom_approved:
            cid = f"APPROVE_BOM:{line.fg_code}"
            oname, orole = _owner_with_role(data, "Tarun Joshi", "NPD head")
            c = candidates.setdefault(
                cid,
                {
                    "action_type": "Approve BOM",
                    "target_key": line.fg_code,
                    "title": f"Approve BOM for {line.fg_code} ({line.fg_name})",
                    "rm_code": None,
                    "rm_name": None,
                    "po_id": None,
                    "vendor_id": None,
                    "vendor_name": None,
                    "owner": oname,
                    "owner_role": orole,
                    "days_stuck": 14,
                    "earliest_build_date": line.build_date,
                    "orders": set(),
                    "confidence": "High",
                },
            )
            c["orders"].add(line.so_id)
            c["earliest_build_date"] = min(c["earliest_build_date"], line.build_date)
            lines_by_candidate[cid][line.plan_line_id] = line
            continue

        for p in line.parts:
            if p.stage in ("In stock", "Kanban weekly stock"):
                continue
            if p.usable_now is not None and p.usable_now >= p.required_qty - 1e-6:
                continue

            for link in p.po_links:
                po_id = link["po_id"]
                po = data.purchase_orders.get(po_id)
                if not po:
                    continue
                v_info = data.vendors.get(po.vendor_id)
                v_name = v_info.name if v_info else po.vendor_id

                if link["allocated_iqc"] > 1e-6:
                    cid = f"CLEAR_IQC:{po_id}"
                    grn_d = rec_min_grn_by_po.get(po_id, data.as_of)
                    dstuck = max(0, (data.as_of - grn_d).days)
                    oname, orole = _owner_with_role(data, "Anjali Verma", "Quality inspector")
                    c = candidates.setdefault(
                        cid,
                        {
                            "action_type": "Clear IQC",
                            "target_key": po_id,
                            "title": f"Clear quality check on {po_id} ({p.rm_code} from {v_name})",
                            "rm_code": p.rm_code,
                            "rm_name": p.rm_name,
                            "po_id": po_id,
                            "vendor_id": po.vendor_id,
                            "vendor_name": v_name,
                            "owner": oname,
                            "owner_role": orole,
                            "days_stuck": dstuck,
                            "earliest_build_date": line.build_date,
                            "orders": set(),
                            "confidence": "High",
                        },
                    )
                    c["orders"].add(line.so_id)
                    c["earliest_build_date"] = min(c["earliest_build_date"], line.build_date)
                    lines_by_candidate[cid][line.plan_line_id] = line

                if not link["is_approved"] and link["allocated_unreceived"] > 1e-6:
                    cid = f"APPROVE_PO:{po_id}"
                    dstuck = max(0, (data.as_of - po.created_at.date()).days)
                    oname, orole = _owner_with_role(data, "Manish Gupta", "Purchase head")
                    c = candidates.setdefault(
                        cid,
                        {
                            "action_type": "Approve PO",
                            "target_key": po_id,
                            "title": f"Approve {po_id} ({p.rm_code} · {v_name})",
                            "rm_code": p.rm_code,
                            "rm_name": p.rm_name,
                            "po_id": po_id,
                            "vendor_id": po.vendor_id,
                            "vendor_name": v_name,
                            "owner": oname,
                            "owner_role": orole,
                            "days_stuck": dstuck,
                            "earliest_build_date": line.build_date,
                            "orders": set(),
                            "confidence": "High",
                        },
                    )
                    c["orders"].add(line.so_id)
                    c["earliest_build_date"] = min(c["earliest_build_date"], line.build_date)
                    lines_by_candidate[cid][line.plan_line_id] = line

                if link["is_approved"] and link["allocated_unreceived"] > 1e-6:
                    cid = f"CHASE_VENDOR:{po_id}"
                    prom_d = date.fromisoformat(link["promised_date"])
                    dstuck = max(0, (data.as_of - prom_d).days)
                    buyer = data.people.get(po.buyer_id)
                    oname, orole = (buyer[0], buyer[2]) if buyer else ("Rohan Mehta", "Buyer")
                    c = candidates.setdefault(
                        cid,
                        {
                            "action_type": "Chase Vendor",
                            "target_key": po_id,
                            "title": f"Chase {v_name} on {po_id} ({p.rm_code})",
                            "rm_code": p.rm_code,
                            "rm_name": p.rm_name,
                            "po_id": po_id,
                            "vendor_id": po.vendor_id,
                            "vendor_name": v_name,
                            "owner": oname,
                            "owner_role": orole,
                            "days_stuck": dstuck,
                            "earliest_build_date": line.build_date,
                            "orders": set(),
                            "confidence": "Medium",
                        },
                    )
                    c["orders"].add(line.so_id)
                    c["earliest_build_date"] = min(c["earliest_build_date"], line.build_date)
                    lines_by_candidate[cid][line.plan_line_id] = line

            if p.shortfall_after_po > 1e-6:
                cid = f"RAISE_PO:{p.rm_code}"
                oname, orole = rm_buyer.get(p.rm_code, ("Manish Gupta", "Purchase head"))
                c = candidates.setdefault(
                    cid,
                    {
                        "action_type": "Raise PO",
                        "target_key": p.rm_code,
                        "title": f"Raise PO for {p.rm_code} ({p.rm_name})",
                        "rm_code": p.rm_code,
                        "rm_name": p.rm_name,
                        "po_id": None,
                        "vendor_id": None,
                        "vendor_name": None,
                        "owner": oname,
                        "owner_role": orole,
                        "days_stuck": max(0, (data.as_of - line.due_date).days) if line.due_date < data.as_of else 1,
                        "earliest_build_date": line.build_date,
                        "orders": set(),
                        "raise_keys": set(),
                        "confidence": "Medium",
                    },
                )
                c["orders"].add(line.so_id)
                c["raise_keys"].add((p.rm_code, line.so_id))
                c["earliest_build_date"] = min(c["earliest_build_date"], line.build_date)
                lines_by_candidate[cid][line.plan_line_id] = line

    actions: list[ChaseAction] = []
    for cid, meta in candidates.items():
        atype = meta["action_type"]
        tkey = meta["target_key"]

        if atype in ("Approve BOM", "Clear IQC"):
            ov = SimulationOverrides(
                approve_bom_fgs=set(base_ov.approve_bom_fgs) | ({tkey} if atype == "Approve BOM" else set()),
                approve_po_ids=set(base_ov.approve_po_ids),
                clear_iqc_po_ids=set(base_ov.clear_iqc_po_ids) | ({tkey} if atype == "Clear IQC" else set()),
                expedite_po_ids=set(base_ov.expedite_po_ids),
                raise_po_keys=set(base_ov.raise_po_keys),
                po_date_shifts=dict(base_ov.po_date_shifts),
                mark_po_arrived=set(base_ov.mark_po_arrived),
                reject_po_qty=dict(base_ov.reject_po_qty),
                vendor_reliability_mult=dict(base_ov.vendor_reliability_mult),
                add_free_stock=dict(base_ov.add_free_stock),
            )
            cf = evaluate_readiness(
                data=data,
                params=params,
                overrides=ov,
                run_monte_carlo=False,
                supplier_model=model,
            )
            extra_units = round(cf.totals.expected_units - base_exp, 2)
            if base_risk_val is not None and cf.totals.value_at_risk_inr is not None:
                val_unlocked: float | None = round(max(0.0, base_risk_val - cf.totals.value_at_risk_inr), 2)
            else:
                val_unlocked = None
        else:
            aff = list(lines_by_candidate[cid].values())
            extra_units, val_unlocked = _incremental_delta_for_lines(
                aff, atype, tkey, model.global_pass_rate
            )

        if extra_units <= 0.01:
            continue

        pts_unlocked = round((extra_units / base_planned) * 100, 2) if base_planned > 0 else 0.0

        days_to_build = max(0, (meta["earliest_build_date"] - data.as_of).days)
        urgency = round(1.0 + 1.0 / (1.0 + days_to_build / 5.0) + min(0.5, meta["days_stuck"] / 30.0), 3)
        recov = RECOVERABILITY.get(atype, 0.6)
        v_id = meta["vendor_id"]
        v_hist_count: int | None = (
            model.vendor_stats[v_id].n_deliveries if v_id and v_id in model.vendor_stats else (0 if v_id else None)
        )
        action_conf = _action_confidence(atype, v_hist_count, recov)
        val_for_rank = val_unlocked if (val_unlocked is not None and val_unlocked > 0) else (extra_units * median_price)
        rank_score = round(val_for_rank * urgency * recov, 2)

        orders_sorted = sorted(meta["orders"])
        val_str = f"Rs {val_unlocked:,.0f}" if val_unlocked is not None else "Unknown INR value"
        why = (
            f"Unlocks +{extra_units:.0f} units (+{pts_unlocked:.1f} pts, {val_str}) across {len(orders_sorted)} order(s); "
            f"earliest build {meta['earliest_build_date']} (urgency {urgency:.2f}x, recoverability {recov:.2f})."
        )

        po_id = meta["po_id"]
        po_qty_val: float | None = round(po_qty_map[po_id], 2) if po_id and po_id in po_qty_map else None
        po_prom_d: date | None = po_prom_map.get(po_id) if po_id else None
        days_past_prom: int | None = max(0, (data.as_of - po_prom_d).days) if po_prom_d else None
        orders_preview = ", ".join(orders_sorted[:4]) + (f" (+{len(orders_sorted) - 4} more)" if len(orders_sorted) > 4 else "")
        v_disp = meta["vendor_name"] or "Supplier"
        if atype == "Chase Vendor" and po_id:
            msg = (
                f"Hi {v_disp} team — Urgent check on {po_id} ({meta['rm_code']} · {meta['rm_name']}): "
                f"PO qty {po_qty_val or 0:.0f}, promised {po_prom_d}, {days_past_prom or 0}d past promised date. "
                f"Please share dispatch/AWB today — unlocks +{extra_units:.0f} units for {orders_preview}."
            )
        elif atype == "Approve PO" and po_id:
            msg = (
                f"Hi {meta['owner']} — Please approve draft {po_id} with {v_disp} ({meta['rm_code']} · {meta['rm_name']}, "
                f"qty {po_qty_val or 0:.0f}, promised {po_prom_d}, stuck {meta['days_stuck']}d). "
                f"Approving unlocks +{extra_units:.0f} units across {orders_preview}."
            )
        elif atype == "Clear IQC" and po_id:
            msg = (
                f"Hi {meta['owner']} — Please prioritize quality check on {po_id} from {v_disp} ({meta['rm_code']} · {meta['rm_name']}, "
                f"PO qty {po_qty_val or 0:.0f}, {meta['days_stuck']}d in dock). "
                f"Clearing unlocks +{extra_units:.0f} units across {orders_preview}."
            )
        elif atype == "Approve BOM":
            msg = (
                f"Hi {meta['owner']} — Please sign off pending BOM for {tkey} (waiting {meta['days_stuck']}d). "
                f"Approval unlocks +{extra_units:.0f} planned units across {orders_preview}."
            )
        else:
            uncovered_qty = sum(
                p.shortfall_after_po
                for ln in lines_by_candidate[cid].values()
                for p in ln.parts
                if p.rm_code == meta["rm_code"]
            )
            po_qty_val = round(uncovered_qty, 2) if uncovered_qty > 0 else po_qty_val
            msg = (
                f"Hi {meta['owner']} — Please raise PO for {meta['rm_code']} ({meta['rm_name']}): "
                f"uncovered shortfall {uncovered_qty:.0f} units with no open PO. "
                f"Covering unlocks +{extra_units:.0f} units across {orders_preview}."
            )

        actions.append(
            ChaseAction(
                action_id=cid,
                rank=0,
                action_type=atype,
                title=meta["title"],
                target_key=tkey,
                rm_code=meta["rm_code"],
                rm_name=meta["rm_name"],
                po_id=po_id,
                vendor_id=meta["vendor_id"],
                vendor_name=meta["vendor_name"],
                owner=meta["owner"],
                owner_role=meta["owner_role"],
                days_stuck=meta["days_stuck"],
                earliest_build_date=meta["earliest_build_date"],
                affected_orders_count=len(orders_sorted),
                affected_orders=orders_sorted,
                units_unlocked=extra_units,
                readiness_points_unlocked=pts_unlocked,
                value_unlocked_inr=val_unlocked,
                urgency_weight=urgency,
                recoverability=recov,
                rank_score=rank_score,
                confidence=action_conf,
                why_ranked=why,
                po_qty=po_qty_val,
                promised_date=prom_d,
                days_past_promise=days_past_prom,
                call_message=msg,
            )
        )

    actions.sort(key=lambda a: (-a.rank_score, -a.units_unlocked, a.action_id))
    for i, act in enumerate(actions, start=1):
        act.rank = i
    return actions
