from collections import defaultdict
from dataclasses import dataclass, field
from datetime import date, timedelta
from typing import Any

import numpy as np

from app.engine.supplier_model import SupplierModel, build_supplier_model
from app.engine.types import (
    BomItem,
    EngineData,
    PlanItem,
    ScoreParameters,
    SimulationOverrides,
)


@dataclass
class PartEval:
    rm_code: str
    rm_name: str
    uom: str
    qty_per_fg: float
    required_qty: float
    reserved_stock_used: float | None
    free_stock_used: float | None
    usable_now: float | None
    in_iqc_qty: float
    incoming_expected: float
    shortfall_after_po: float
    bom_status: str
    stage: str
    owner: str
    limiting_factor: bool
    po_links: list[dict[str, Any]]
    reason: str
    avail_stock_for_build: float = 0.0
    raw_incoming_expected: float = 0.0
    raw_shortfall_after_po: float = 0.0
    delta_links: list[dict[str, Any]] = field(default_factory=list)


@dataclass
class LineEval:
    plan_line_id: str
    build_date: date
    so_id: str
    customer_id: str
    customer_name: str
    customer_segment: str
    due_date: date
    so_status: str
    fg_code: str
    fg_name: str
    fg_category: str
    bom_approved: bool
    is_past: bool
    planned_qty: float
    actual_built_qty: float | None
    can_build_today_units: float | None
    expected_units: float
    low_units: float
    high_units: float
    unit_price_inr: float | None
    order_value_inr: float | None
    value_at_risk_inr: float | None
    primary_blocker: str
    why_sentence: str
    parts: list[PartEval]


@dataclass
class AggregateTotals:
    planned_units: float
    can_build_today_units: float | None
    expected_units: float
    low_units: float
    high_units: float
    can_build_today_pct: float | None
    expected_pct: float
    low_pct: float
    high_pct: float
    planned_value_inr: float | None
    value_at_risk_inr: float | None
    unknown_price_units: float
    has_unknown_price: bool


@dataclass
class PlanIntegrityResult:
    reported_score_pct: float
    honest_score_pct: float
    reported_planned_units: float
    deferred_out_units: float
    deferred_out_lines: int
    carried_over_units: float
    carried_over_lines: int
    cancelled_so_units: float
    cancelled_so_lines: int
    active_so_score_pct: float
    carryover_catchup_built_units: float
    explanation: str
    deferred_out_detail: list[dict[str, Any]] = field(default_factory=list)


@dataclass
class ReadinessResult:
    as_of: date
    month: str
    snapshot_date: date | None
    has_snapshot: bool
    past_built_against_plan: float
    past_planned_units: float
    carryover_catchup_built: float
    future_planned_units: float
    future_expected_units: float
    totals: AggregateTotals
    line_results: list[LineEval]
    day_groups: list[tuple[date, bool, AggregateTotals, list[LineEval], str, str]]
    order_groups: list[tuple[str, AggregateTotals, list[LineEval], str, str]]
    product_groups: list[tuple[str, AggregateTotals, list[LineEval], str, str]]
    plan_integrity: PlanIntegrityResult
    supplier_model: SupplierModel
    po_state: dict[str, dict[str, Any]]
    # Extra audit counts for confidence badge
    unknown_price_lines: int
    pending_bom_lines: int
    waiting_iqc_receipts: int
    unapproved_open_pos: int
    safe_to_promise_by_order: dict[str, tuple[date | None, str]] = field(default_factory=dict)


def _owner_name(data: EngineData, person_id: str | None, fallback: str = "Manish Gupta") -> str:
    if person_id and person_id in data.people:
        return data.people[person_id][0]
    return fallback


def _month_bounds(month: str) -> tuple[date, date]:
    year, m = int(month[:4]), int(month[5:7])
    start = date(year, m, 1)
    if m == 12:
        end = date(year, 12, 31)
    else:
        end = date(year, m + 1, 1) - timedelta(days=1)
    return start, end


def _aggregate_totals(
    lines: list[LineEval],
    trial_matrix: np.ndarray | None,
    line_indices: list[int],
    has_snapshot: bool,
) -> AggregateTotals:
    planned = sum(l.planned_qty for l in lines)
    expected = sum(l.expected_units for l in lines)

    # Can build today: None if any future line has unknown stock
    can_today_vals = [l.can_build_today_units for l in lines]
    if not has_snapshot and any(not l.is_past for l in lines):
        can_today: float | None = None
    elif any(v is None for v in can_today_vals):
        can_today = None
    else:
        can_today = sum(v for v in can_today_vals if v is not None)

    if trial_matrix is not None and line_indices:
        port_trials = trial_matrix[line_indices, :].sum(axis=0)
        low_u = float(np.percentile(port_trials, 10))
        high_u = float(np.percentile(port_trials, 90))
    else:
        low_u = sum(l.low_units for l in lines)
        high_u = sum(l.high_units for l in lines)

    known_vals = [l.order_value_inr for l in lines if l.order_value_inr is not None]
    known_risk = [l.value_at_risk_inr for l in lines if l.value_at_risk_inr is not None]
    unk_units = sum(l.planned_qty for l in lines if l.order_value_inr is None)

    planned_val = sum(known_vals) if known_vals else None
    risk_val = sum(known_risk) if known_risk else None

    return AggregateTotals(
        planned_units=round(planned, 2),
        can_build_today_units=round(can_today, 2) if can_today is not None else None,
        expected_units=round(expected, 2),
        low_units=round(low_u, 2),
        high_units=round(high_u, 2),
        can_build_today_pct=round((can_today / planned) * 100, 2) if (can_today is not None and planned > 0) else (0.0 if can_today == 0 else None),
        expected_pct=round((expected / planned) * 100, 2) if planned > 0 else 0.0,
        low_pct=round((low_u / planned) * 100, 2) if planned > 0 else 0.0,
        high_pct=round((high_u / planned) * 100, 2) if planned > 0 else 0.0,
        planned_value_inr=round(planned_val, 2) if planned_val is not None else None,
        value_at_risk_inr=round(risk_val, 2) if risk_val is not None else None,
        unknown_price_units=round(unk_units, 2),
        has_unknown_price=unk_units > 0,
    )


def evaluate_readiness(
    data: EngineData,
    params: ScoreParameters | None = None,
    overrides: SimulationOverrides | None = None,
    run_monte_carlo: bool = True,
    supplier_model: SupplierModel | None = None,
    allocation_policy: str = "earliest_due_date",
) -> ReadinessResult:
    params = params or ScoreParameters()
    overrides = overrides or SimulationOverrides()
    model = supplier_model or build_supplier_model(data, params)

    # 1. Allocate production actuals in target month (< as_of) to past plan lines
    month_prefix = f"{data.month}-"
    actuals_in_month_by_sf: dict[tuple[str, str], float] = defaultdict(float)
    for a in data.actuals:
        if a.build_date < data.as_of and a.build_date.isoformat().startswith(month_prefix):
            actuals_in_month_by_sf[(a.so_id, a.fg_code)] += a.built_qty

    past_lines_by_sf: dict[tuple[str, str], list[PlanItem]] = defaultdict(list)
    for pl in data.plan_lines:
        if pl.build_date < data.as_of:
            past_lines_by_sf[(pl.so_id, pl.fg_code)].append(pl)

    past_built_by_line: dict[str, float] = {}
    matched_actuals_total = 0.0
    for sf_key, lines in past_lines_by_sf.items():
        lines_sorted = sorted(lines, key=lambda x: (x.build_date, x.plan_line_id))
        rem_actual = actuals_in_month_by_sf.get(sf_key, 0.0)
        for l in lines_sorted:
            take = min(l.planned_qty, rem_actual)
            past_built_by_line[l.plan_line_id] = take
            rem_actual -= take
            matched_actuals_total += take

    total_actuals_in_month = sum(actuals_in_month_by_sf.values())
    carryover_catchup_built = max(0.0, total_actuals_in_month - matched_actuals_total)

    # 2. Prepare mutable stock pools & roll forward if snapshot_date < as_of
    has_stock = data.has_snapshot or bool(overrides.add_free_stock)
    reserved_pool: dict[tuple[str, str], float] = dict(data.reserved_stock)
    free_pool: dict[str, float] = dict(data.free_stock)
    for rm_code, extra in overrides.add_free_stock.items():
        free_pool[rm_code] = max(0.0, free_pool.get(rm_code, 0.0) + extra)

    # Identify RMs present in snapshots vs RMs completely missing from snapshots
    snap_rms: set[str] = {rm for rm, _ in data.reserved_stock} | set(data.free_stock)
    missing_snap_ledger_rms: set[str] = set()

    pol_by_id_all = {pl.po_line_id: pl for pl in data.purchase_order_lines}
    if data.has_snapshot:
        # 2a. For RMs completely absent from inventory_snapshots (e.g. RM-BKP-60, RM-ICH-0001, RM-MTB-75),
        #     derive physical stores balance from QC-passed receipts minus builds (never silently 0!)
        all_bom_rms = {b.rm_code for items in data.bom_by_fg.values() for b in items if b.bom_status == "approved"}
        for rm in all_bom_rms - snap_rms:
            missing_snap_ledger_rms.add(rm)
        if missing_snap_ledger_rms:
            for r in data.receipts:
                qc = data.quality_checks.get(r.receipt_id)
                if qc is None:
                    continue
                pl_info = pol_by_id_all.get(r.po_line_id)
                po_info = data.purchase_orders.get(pl_info.po_id) if pl_info else None
                if pl_info and po_info and pl_info.rm_code in missing_snap_ledger_rms:
                    if po_info.so_id:
                        k = (pl_info.rm_code, po_info.so_id)
                        reserved_pool[k] = reserved_pool.get(k, 0.0) + qc.qty_passed
                    else:
                        free_pool[pl_info.rm_code] = free_pool.get(pl_info.rm_code, 0.0) + qc.qty_passed
            for act in data.actuals:
                for b in data.bom_by_fg.get(act.fg_code, []):
                    if b.bom_status == "approved" and b.rm_code in missing_snap_ledger_rms:
                        need = act.built_qty * b.qty_per_fg
                        k = (b.rm_code, act.so_id)
                        if k in reserved_pool:
                            used = min(need, reserved_pool[k])
                            reserved_pool[k] -= used
                            need -= used
                        if need > 0 and b.rm_code in free_pool:
                            free_pool[b.rm_code] = max(0.0, free_pool[b.rm_code] - need)

    if data.has_snapshot and data.snapshot_date is not None and data.snapshot_date < data.as_of:
        for r in data.receipts:
            qc = data.quality_checks.get(r.receipt_id)
            if qc is None:
                continue
            usable_d = max(r.grn_date, qc.checked_at.date())
            if data.snapshot_date <= usable_d < data.as_of:
                pl_info = pol_by_id_all.get(r.po_line_id)
                po_info = data.purchase_orders.get(pl_info.po_id) if pl_info else None
                if pl_info and po_info and pl_info.rm_code not in missing_snap_ledger_rms:
                    if po_info.so_id:
                        k = (pl_info.rm_code, po_info.so_id)
                        reserved_pool[k] = reserved_pool.get(k, 0.0) + qc.qty_passed
                    else:
                        free_pool[pl_info.rm_code] = free_pool.get(pl_info.rm_code, 0.0) + qc.qty_passed

        # Subtract RM consumed by builds in [snapshot_date, as_of)
        for act in data.actuals:
            if data.snapshot_date <= act.build_date < data.as_of:
                for b in data.bom_by_fg.get(act.fg_code, []):
                    if b.bom_status != "approved" or b.rm_code in missing_snap_ledger_rms:
                        continue
                    need = act.built_qty * b.qty_per_fg
                    k = (b.rm_code, act.so_id)
                    if k in reserved_pool:
                        used = min(need, reserved_pool[k])
                        reserved_pool[k] -= used
                        need -= used
                    if need > 0 and b.rm_code in free_pool:
                        free_pool[b.rm_code] = max(0.0, free_pool[b.rm_code] - need)

    # Identify Kanban/VMI blanket consumables (0 PO lines before as_of & >=1,000 free stock)
    rms_with_pos = {pl.rm_code for pl in data.purchase_order_lines}
    kanban_rms: dict[str, float] = {
        rm: qty
        for rm, qty in free_pool.items()
        if rm not in rms_with_pos and qty >= 1000.0
    }
    # Separate today's physical free pool from weekly-replenished future Kanban pool
    today_free_pool: dict[str, float] = dict(free_pool)
    future_kanban_last_week: dict[str, int] = {}

    # 3. Prepare PO & Receipt state with overrides
    recs_by_pol: dict[str, list[Any]] = defaultdict(list)
    for r in data.receipts:
        recs_by_pol[r.po_line_id].append(r)

    # Historical buyer fallback per RM
    rm_default_buyer: dict[str, str] = {}
    for pol in data.purchase_order_lines:
        po = data.purchase_orders.get(pol.po_id)
        if po and pol.rm_code not in rm_default_buyer:
            rm_default_buyer[pol.rm_code] = po.buyer_id

    pol_open_state: list[dict[str, Any]] = []
    po_level_meta: dict[str, dict[str, Any]] = {}
    waiting_iqc_receipts_count = 0
    unapproved_open_pos_set: set[str] = set()

    # Track per-PO rejection budget if simulated
    po_reject_rem = dict(overrides.reject_po_qty)

    for pol in data.purchase_order_lines:
        po = data.purchase_orders.get(pol.po_id)
        if po is None:
            continue
        recs = recs_by_pol.get(pol.po_line_id, [])
        passed_qty = 0.0
        total_rec = 0.0
        in_iqc_list: list[tuple[date, float]] = []
        for rec in recs:
            total_rec += rec.qty
            qc = data.quality_checks.get(rec.receipt_id)
            if qc is not None:
                passed_qty += qc.qty_passed
            else:
                if po.po_id in overrides.clear_iqc_po_ids:
                    vs = model.vendor_stats.get(po.vendor_id)
                    pr = vs.shrunk_pass_rate if vs else model.global_pass_rate
                    cleared_usable = rec.qty * pr
                    if po.so_id:
                        reserved_pool[(pol.rm_code, po.so_id)] = reserved_pool.get((pol.rm_code, po.so_id), 0.0) + cleared_usable
                    else:
                        free_pool[pol.rm_code] = free_pool.get(pol.rm_code, 0.0) + cleared_usable
                        today_free_pool[pol.rm_code] = today_free_pool.get(pol.rm_code, 0.0) + cleared_usable
                    passed_qty += rec.qty
                else:
                    waiting_iqc_receipts_count += 1
                    in_iqc_list.append((rec.grn_date, rec.qty))

        # Apply simulated arrived / rejected overrides
        is_marked_arrived = po.po_id in overrides.mark_po_arrived
        is_approved = (po.approved_at is not None) or (po.po_id in overrides.approve_po_ids)
        delta_days = overrides.po_date_shifts.get(po.po_id, 0)
        promised = pol.promised_date + timedelta(days=delta_days)

        in_iqc_total = sum(q for _, q in in_iqc_list)
        if is_marked_arrived:
            # Everything outstanding arrives and passes today -> usable_now!
            vs = model.vendor_stats.get(po.vendor_id)
            pr = vs.shrunk_pass_rate if vs else model.global_pass_rate
            rem_to_arrive = max(0.0, pol.qty - passed_qty)
            rej = min(rem_to_arrive, po_reject_rem.get(po.po_id, 0.0))
            if rej > 0:
                po_reject_rem[po.po_id] -= rej
            usable_arrived = max(0.0, (rem_to_arrive - rej) * pr)
            if po.so_id:
                reserved_pool[(pol.rm_code, po.so_id)] = reserved_pool.get((pol.rm_code, po.so_id), 0.0) + usable_arrived
            else:
                free_pool[pol.rm_code] = free_pool.get(pol.rm_code, 0.0) + usable_arrived
                today_free_pool[pol.rm_code] = today_free_pool.get(pol.rm_code, 0.0) + usable_arrived
            outstanding_unrec = 0.0
            in_iqc_list = []
            in_iqc_total = 0.0
        else:
            outstanding_total = max(0.0, pol.qty - passed_qty)
            if po.po_id in po_reject_rem and po_reject_rem[po.po_id] > 0:
                rej = min(outstanding_total, po_reject_rem[po.po_id])
                po_reject_rem[po.po_id] -= rej
                outstanding_total = max(0.0, outstanding_total - rej)
                # Reduce in_iqc first if any
                new_iqc: list[tuple[date, float]] = []
                rej_iqc = rej
                for gdate, iq in in_iqc_list:
                    take_r = min(iq, rej_iqc)
                    rej_iqc -= take_r
                    if iq - take_r > 1e-6:
                        new_iqc.append((gdate, iq - take_r))
                in_iqc_list = new_iqc
                in_iqc_total = sum(q for _, q in in_iqc_list)
            outstanding_unrec = max(0.0, outstanding_total - in_iqc_total)

        if outstanding_unrec > 0 or in_iqc_total > 0:
            if not is_approved:
                unapproved_open_pos_set.add(po.po_id)
            is_partly_rec = 0.0 < total_rec < pol.qty
            state_entry = {
                "po_line_id": pol.po_line_id,
                "po_id": po.po_id,
                "vendor_id": po.vendor_id,
                "buyer_id": po.buyer_id,
                "so_id": po.so_id,
                "rm_code": pol.rm_code,
                "qty": pol.qty,
                "unit_price": pol.unit_price,
                "promised_date": promised,
                "created_at": po.created_at,
                "is_approved": is_approved,
                "is_partly_received": is_partly_rec,
                "expedited": po.po_id in overrides.expedite_po_ids,
                "in_iqc_list": in_iqc_list,  # mutable remaining [(grn_date, rem_qty)]
                "rem_iqc": in_iqc_total,
                "rem_unrec": outstanding_unrec,
                "passed_qty": passed_qty,
                "total_received": total_rec,
                "currency": po.currency,
            }
            pol_open_state.append(state_entry)
            po_level_meta[po.po_id] = {
                "po_id": po.po_id,
                "vendor_id": po.vendor_id,
                "buyer_id": po.buyer_id,
                "so_id": po.so_id,
                "is_approved": is_approved,
                "is_partly_received": is_partly_rec,
                "promised_date": promised,
                "created_at": po.created_at,
                "expedited": po.po_id in overrides.expedite_po_ids,
                "currency": po.currency,
            }

    # Index open PO lines by (rm_code, so_id) and (rm_code, None)
    pol_by_rm_so: dict[tuple[str, str | None], list[dict[str, Any]]] = defaultdict(list)
    for st in pol_open_state:
        pol_by_rm_so[(st["rm_code"], st["so_id"])].append(st)
    for rm_so_k in pol_by_rm_so:
        pol_by_rm_so[rm_so_k].sort(key=lambda x: (x["promised_date"], x["po_line_id"]))

    # 4. Sort future plan lines deterministically by allocation policy
    def _so_due(so_id: str) -> date:
        so = data.sales_orders.get(so_id)
        return so[1] if so else date(2099, 12, 31)

    if allocation_policy == "highest_value_first":
        future_lines = sorted(
            [pl for pl in data.plan_lines if pl.build_date >= data.as_of],
            key=lambda pl: (
                -(data.so_line_prices.get((pl.so_id, pl.fg_code)) or 0.0),
                _so_due(pl.so_id),
                pl.build_date,
                pl.so_id,
                pl.plan_line_id,
            ),
        )
    else:
        future_lines = sorted(
            [pl for pl in data.plan_lines if pl.build_date >= data.as_of],
            key=lambda pl: (_so_due(pl.so_id), pl.build_date, pl.so_id, pl.plan_line_id),
        )
    past_lines = sorted(
        [pl for pl in data.plan_lines if pl.build_date < data.as_of],
        key=lambda pl: (pl.build_date, pl.plan_line_id),
    )

    # Pre-check BOM status per FG
    bom_status_by_fg: dict[str, tuple[bool, list[BomItem]]] = {}
    for fg_code, items in data.bom_by_fg.items():
        if fg_code in overrides.approve_bom_fgs:
            bom_status_by_fg[fg_code] = (True, items)
        else:
            has_pending = any(b.bom_status != "approved" for b in items)
            approved_only = [b for b in items if b.bom_status == "approved"]
            bom_status_by_fg[fg_code] = (not has_pending and len(approved_only) > 0, items)

    # Helper to resolve order metadata
    def _order_meta(so_id: str) -> tuple[str, str, str, date, str]:
        so = data.sales_orders.get(so_id)
        if not so:
            return ("", "Unknown Customer", "Unknown", date(2099, 12, 31), "unknown")
        cust_id, due_d, status = so
        cust = data.customers.get(cust_id)
        return (cust_id, cust[0] if cust else cust_id, cust[1] if cust else "", due_d, status)

    line_evals_by_id: dict[str, LineEval] = {}
    # Store Monte Carlo inputs per future line
    mc_line_specs: list[dict[str, Any]] = []
    unknown_price_lines_count = 0
    pending_bom_lines_count = 0

    # Evaluate past lines
    for pl in past_lines:
        cust_id, cust_name, cust_seg, due_d, so_status = _order_meta(pl.so_id)
        fg_info = data.products.get(pl.fg_code)
        fg_name = fg_info[0] if fg_info else pl.fg_code
        fg_cat = fg_info[2] if fg_info else ""
        bom_ok, _ = bom_status_by_fg.get(pl.fg_code, (False, []))
        unit_price = data.so_line_prices.get((pl.so_id, pl.fg_code))
        if unit_price is None:
            unknown_price_lines_count += 1
        built = past_built_by_line.get(pl.plan_line_id, 0.0)
        order_val = pl.planned_qty * unit_price if unit_price is not None else None
        risk_val = max(0.0, pl.planned_qty - built) * unit_price if unit_price is not None else None
        short = max(0.0, pl.planned_qty - built)
        if short <= 0:
            blocker = "Completed"
            why = f"Built {built:.0f} of {pl.planned_qty:.0f} planned units on or before {data.as_of - timedelta(days=1)}."
        else:
            blocker = "Missed past build"
            why = f"Only {built:.0f} of {pl.planned_qty:.0f} planned units were built before {data.as_of}; {short:.0f} units behind plan."

        line_evals_by_id[pl.plan_line_id] = LineEval(
            plan_line_id=pl.plan_line_id,
            build_date=pl.build_date,
            so_id=pl.so_id,
            customer_id=cust_id,
            customer_name=cust_name,
            customer_segment=cust_seg,
            due_date=due_d,
            so_status=so_status,
            fg_code=pl.fg_code,
            fg_name=fg_name,
            fg_category=fg_cat,
            bom_approved=bom_ok,
            is_past=True,
            planned_qty=pl.planned_qty,
            actual_built_qty=round(built, 2),
            can_build_today_units=round(built, 2),
            expected_units=round(built, 2),
            low_units=round(built, 2),
            high_units=round(built, 2),
            unit_price_inr=unit_price,
            order_value_inr=round(order_val, 2) if order_val is not None else None,
            value_at_risk_inr=round(risk_val, 2) if risk_val is not None else None,
            primary_blocker=blocker,
            why_sentence=why,
            parts=[],
        )

    # Evaluate future lines deterministically
    for pl in future_lines:
        cust_id, cust_name, cust_seg, due_d, so_status = _order_meta(pl.so_id)
        fg_info = data.products.get(pl.fg_code)
        fg_name = fg_info[0] if fg_info else pl.fg_code
        fg_cat = fg_info[2] if fg_info else ""
        bom_ok, bom_items = bom_status_by_fg.get(pl.fg_code, (False, []))
        unit_price = data.so_line_prices.get((pl.so_id, pl.fg_code))
        if unit_price is None:
            unknown_price_lines_count += 1
        order_val = pl.planned_qty * unit_price if unit_price is not None else None

        if not bom_ok:
            pending_bom_lines_count += 1
            npd_owner = _owner_name(data, "P11", "Tarun Joshi")
            parts_eval = [
                PartEval(
                    rm_code=b.rm_code,
                    rm_name=data.products[b.rm_code][0] if b.rm_code in data.products else b.rm_code,
                    uom=data.products[b.rm_code][3] if b.rm_code in data.products else "pcs",
                    qty_per_fg=b.qty_per_fg,
                    required_qty=pl.planned_qty * b.qty_per_fg,
                    reserved_stock_used=0.0 if has_stock else None,
                    free_stock_used=0.0 if has_stock else None,
                    usable_now=0.0 if has_stock else None,
                    in_iqc_qty=0.0,
                    incoming_expected=0.0,
                    shortfall_after_po=pl.planned_qty * b.qty_per_fg,
                    bom_status="approved" if pl.fg_code in overrides.approve_bom_fgs else b.bom_status,
                    stage="BOM not approved",
                    owner=npd_owner,
                    limiting_factor=(b.bom_status != "approved"),
                    po_links=[],
                    reason=f"BOM line is {b.bom_status}; NPD approval required before build.",
                )
                for b in bom_items
            ]
            line_evals_by_id[pl.plan_line_id] = LineEval(
                plan_line_id=pl.plan_line_id,
                build_date=pl.build_date,
                so_id=pl.so_id,
                customer_id=cust_id,
                customer_name=cust_name,
                customer_segment=cust_seg,
                due_date=due_d,
                so_status=so_status,
                fg_code=pl.fg_code,
                fg_name=fg_name,
                fg_category=fg_cat,
                bom_approved=False,
                is_past=False,
                planned_qty=pl.planned_qty,
                actual_built_qty=None,
                can_build_today_units=0.0 if has_stock else None,
                expected_units=0.0,
                low_units=0.0,
                high_units=0.0,
                unit_price_inr=unit_price,
                order_value_inr=round(order_val, 2) if order_val is not None else None,
                value_at_risk_inr=round(order_val, 2) if order_val is not None else None,
                primary_blocker="BOM not approved",
                why_sentence=f"Blocked: {pl.fg_code} BOM has pending engineering approval (owner: {npd_owner}).",
                parts=parts_eval,
            )
            mc_line_specs.append({"plan_line": pl, "bom_blocked": True, "part_specs": []})
            continue

        # Allocate reserved stock, then free stock, then open POs per BOM RM
        parts_eval = []
        part_specs_mc: list[dict[str, Any]] = []
        today_caps: list[float] = []
        exp_caps: list[float] = []

        for b in bom_items:
            req = pl.planned_qty * b.qty_per_fg
            rm_info = data.products.get(b.rm_code)
            rm_name = rm_info[0] if rm_info else b.rm_code
            rm_uom = rm_info[3] if rm_info else "pcs"

            used_res: float | None
            used_free_today: float | None
            usable_now: float | None
            if has_stock:
                res_avail = reserved_pool.get((b.rm_code, pl.so_id), 0.0)
                used_res_val = min(req, res_avail)
                reserved_pool[(b.rm_code, pl.so_id)] = res_avail - used_res_val
                used_res = used_res_val

                rem_req = req - used_res_val
                today_free_avail = today_free_pool.get(b.rm_code, 0.0)
                used_free_val = min(rem_req, today_free_avail)
                today_free_pool[b.rm_code] = today_free_avail - used_free_val
                used_free_today = used_free_val

                usable_today_val = used_res_val + used_free_val
                usable_now = usable_today_val

                if b.rm_code in kanban_rms:
                    wk = pl.build_date.isocalendar()[1]
                    if future_kanban_last_week.get(b.rm_code) != wk:
                        free_pool[b.rm_code] = max(free_pool.get(b.rm_code, 0.0), kanban_rms[b.rm_code])
                        future_kanban_last_week[b.rm_code] = wk
                    fut_free_avail = free_pool.get(b.rm_code, 0.0)
                    used_free_fut = min(rem_req, fut_free_avail)
                    free_pool[b.rm_code] = fut_free_avail - used_free_fut
                    future_stock_avail = used_res_val + used_free_fut
                    shortfall = max(0.0, req - future_stock_avail)
                else:
                    future_stock_avail = usable_today_val
                    shortfall = max(0.0, req - usable_today_val)
            else:
                used_res = None
                used_free_today = None
                usable_now = None
                future_stock_avail = 0.0
                shortfall = req

            # Allocate open POs (order-specific POs first, then unallocated POs)
            candidate_pols = pol_by_rm_so.get((b.rm_code, pl.so_id), []) + pol_by_rm_so.get((b.rm_code, None), [])
            rem_short = shortfall
            in_iqc_alloc = 0.0
            incoming_exp = 0.0
            po_links: list[dict[str, Any]] = []
            mc_allocs: list[dict[str, Any]] = []
            delta_links: list[dict[str, Any]] = []
            stages_seen: list[str] = []
            part_owner = _owner_name(data, rm_default_buyer.get(b.rm_code), "Manish Gupta")

            for st in candidate_pols:
                if rem_short <= 1e-6:
                    break
                take_iqc = min(rem_short, st["rem_iqc"])
                take_unrec = 0.0
                iqc_exp_part = 0.0
                iqc_slices: list[tuple[date, float]] = []
                if take_iqc > 1e-6:
                    st["rem_iqc"] -= take_iqc
                    rem_short -= take_iqc
                    in_iqc_alloc += take_iqc
                    # Consume from in_iqc_list
                    need_iqc = take_iqc
                    new_list: list[tuple[date, float]] = []
                    for gdate, gqty in st["in_iqc_list"]:
                        if need_iqc <= 1e-6:
                            new_list.append((gdate, gqty))
                            continue
                        sub = min(need_iqc, gqty)
                        need_iqc -= sub
                        iqc_slices.append((gdate, sub))
                        p_clr = model.p_iqc_clears_by(gdate, pl.build_date)
                        vs = model.vendor_stats.get(st["vendor_id"])
                        pr = vs.shrunk_pass_rate if vs else model.global_pass_rate
                        iqc_exp_part += sub * p_clr * pr
                        if gqty - sub > 1e-6:
                            new_list.append((gdate, gqty - sub))
                    st["in_iqc_list"] = new_list
                    stages_seen.append("In quality check")
                    part_owner = _owner_name(data, "P14", "Anjali Verma")

                if rem_short > 1e-6 and st["rem_unrec"] > 1e-6:
                    take_unrec = min(rem_short, st["rem_unrec"])
                    st["rem_unrec"] -= take_unrec
                    rem_short -= take_unrec

                unrec_exp_part = 0.0
                if take_unrec > 1e-6:
                    if st["expedited"]:
                        vs = model.vendor_stats.get(st["vendor_id"])
                        pr = vs.shrunk_pass_rate if vs else model.global_pass_rate
                        p_po = pr
                    else:
                        rel_mult = overrides.vendor_reliability_mult.get(st["vendor_id"], 1.0)
                        p_po = model.p_po_line_usable_by(
                            vendor_id=st["vendor_id"],
                            promised_date=st["promised_date"],
                            build_date=pl.build_date,
                            is_approved=st["is_approved"],
                            is_partly_received=st["is_partly_received"],
                            reliability_mult=rel_mult,
                        )
                    unrec_exp_part = take_unrec * p_po
                    if not st["is_approved"]:
                        stages_seen.append("PO awaiting approval")
                        part_owner = _owner_name(data, "P07", "Manish Gupta")
                    elif st["is_partly_received"]:
                        stages_seen.append("Partly received")
                        part_owner = _owner_name(data, st["buyer_id"], "Rohan Mehta")
                    else:
                        stages_seen.append("PO raised (with supplier)")
                        part_owner = _owner_name(data, st["buyer_id"], "Rohan Mehta")

                if take_iqc > 1e-6 or take_unrec > 1e-6:
                    vs = model.vendor_stats.get(st["vendor_id"])
                    pr = vs.shrunk_pass_rate if vs else model.global_pass_rate
                    incoming_exp += iqc_exp_part + unrec_exp_part
                    v_info = data.vendors.get(st["vendor_id"])
                    po_links.append(
                        {
                            "po_id": st["po_id"],
                            "po_line_id": st["po_line_id"],
                            "vendor_id": st["vendor_id"],
                            "vendor_name": v_info.name if v_info else st["vendor_id"],
                            "buyer": _owner_name(data, st["buyer_id"]),
                            "promised_date": st["promised_date"].isoformat(),
                            "is_approved": st["is_approved"],
                            "allocated_iqc": round(take_iqc, 2),
                            "allocated_unreceived": round(take_unrec, 2),
                            "expected_usable": round(iqc_exp_part + unrec_exp_part, 2),
                            "currency": st["currency"],
                        }
                    )
                    delta_links.append(
                        {
                            "po_id": st["po_id"],
                            "pass_rate": pr,
                            "raw_iqc": take_iqc,
                            "raw_iqc_exp": iqc_exp_part,
                            "raw_unrec": take_unrec,
                            "raw_unrec_exp": unrec_exp_part,
                        }
                    )
                    mc_allocs.append(
                        {
                            "po_id": st["po_id"],
                            "vendor_id": st["vendor_id"],
                            "iqc_slices": iqc_slices,
                            "unrec_qty": take_unrec,
                        }
                    )

            # Check simulated Raise PO override
            if rem_short > 1e-6 and (b.rm_code, pl.so_id) in overrides.raise_po_keys:
                incoming_exp += rem_short * model.global_pass_rate
                stages_seen.append("Simulated PO raised")
                mc_allocs.append({"po_id": f"SIM-{pl.so_id}-{b.rm_code}", "vendor_id": "", "iqc_slices": [], "unrec_qty": rem_short, "forced_ready": True})
                rem_short = 0.0

            shortfall_after_po = max(0.0, rem_short)
            if shortfall <= 1e-6:
                if b.rm_code in kanban_rms and (usable_now or 0.0) < req - 1e-6:
                    stage = "Kanban weekly stock"
                    reason = f"Kanban/VMI consumable replenished weekly in stores ({kanban_rms[b.rm_code]:,.0f} baseline; {req:.0f} {rm_uom} covered)."
                else:
                    stage = "In stock"
                    reason = f"All {req:.0f} {rm_uom} available in physical passed stock."
            elif shortfall_after_po > 1e-6 and not po_links:
                stage = "PO not raised"
                reason = f"Need {req:.0f} {rm_uom}, only {future_stock_avail:.0f} usable in stock, and no open PO covers {shortfall_after_po:.0f} missing."
            elif shortfall_after_po > 1e-6:
                stage = stages_seen[0] if stages_seen else "Received short"
                reason = f"Need {req:.0f}, usable {future_stock_avail:.0f}; PO covers part but {shortfall_after_po:.0f} still unplaced."
            else:
                stage = stages_seen[0] if stages_seen else "PO raised (with supplier)"
                reason = f"Need {req:.0f}, usable {future_stock_avail:.0f}; expecting {incoming_exp:.1f} from {len(po_links)} open PO(s) by {pl.build_date}."

            today_u = (
                min(pl.planned_qty, float(int(usable_now // b.qty_per_fg)))
                if usable_now is not None
                else 0.0
            )
            avail_exp = future_stock_avail + incoming_exp
            exp_u = min(pl.planned_qty, float(int((avail_exp + 1e-9) // b.qty_per_fg)))

            today_caps.append(today_u)
            exp_caps.append(exp_u)

            parts_eval.append(
                PartEval(
                    rm_code=b.rm_code,
                    rm_name=rm_name,
                    uom=rm_uom,
                    qty_per_fg=b.qty_per_fg,
                    required_qty=round(req, 2),
                    reserved_stock_used=round(used_res, 2) if used_res is not None else None,
                    free_stock_used=round(used_free_today, 2) if used_free_today is not None else None,
                    usable_now=round(usable_now, 2) if usable_now is not None else None,
                    in_iqc_qty=round(in_iqc_alloc, 2),
                    incoming_expected=round(incoming_exp, 2),
                    shortfall_after_po=round(shortfall_after_po, 2),
                    bom_status=b.bom_status,
                    stage=stage,
                    owner=part_owner,
                    limiting_factor=False,
                    po_links=po_links,
                    reason=reason,
                    avail_stock_for_build=future_stock_avail,
                    raw_incoming_expected=incoming_exp,
                    raw_shortfall_after_po=shortfall_after_po,
                    delta_links=delta_links,
                )
            )
            part_specs_mc.append(
                {
                    "qty_per_fg": b.qty_per_fg,
                    "usable_now": future_stock_avail,
                    "allocs": mc_allocs,
                }
            )

        can_today_line = min(today_caps) if (has_stock and today_caps) else (pl.planned_qty if (has_stock and not bom_items) else None)
        exp_line = min(exp_caps) if exp_caps else pl.planned_qty

        # Identify limiting parts
        limiting_parts = []
        for p, ec in zip(parts_eval, exp_caps, strict=True):
            if ec <= exp_line + 1e-6 and ec < pl.planned_qty:
                p.limiting_factor = True
                limiting_parts.append(p)

        if exp_line >= pl.planned_qty:
            primary_blocker = "Ready"
            why = f"All {pl.planned_qty:.0f} units expected ready by {pl.build_date}."
        elif limiting_parts:
            lp = limiting_parts[0]
            primary_blocker = lp.stage
            why = f"Short on {lp.rm_code} ({lp.rm_name}): {lp.reason} Owner: {lp.owner}."
        else:
            primary_blocker = "Material constraint"
            why = f"Expected {exp_line:.0f} of {pl.planned_qty:.0f} units by {pl.build_date}."

        risk_val = max(0.0, pl.planned_qty - exp_line) * unit_price if unit_price is not None else None

        line_evals_by_id[pl.plan_line_id] = LineEval(
            plan_line_id=pl.plan_line_id,
            build_date=pl.build_date,
            so_id=pl.so_id,
            customer_id=cust_id,
            customer_name=cust_name,
            customer_segment=cust_seg,
            due_date=due_d,
            so_status=so_status,
            fg_code=pl.fg_code,
            fg_name=fg_name,
            fg_category=fg_cat,
            bom_approved=True,
            is_past=False,
            planned_qty=pl.planned_qty,
            actual_built_qty=None,
            can_build_today_units=round(can_today_line, 2) if can_today_line is not None else None,
            expected_units=round(exp_line, 2),
            low_units=round(exp_line, 2),
            high_units=round(exp_line, 2),
            unit_price_inr=unit_price,
            order_value_inr=round(order_val, 2) if order_val is not None else None,
            value_at_risk_inr=round(risk_val, 2) if risk_val is not None else None,
            primary_blocker=primary_blocker,
            why_sentence=why,
            parts=parts_eval,
        )
        mc_line_specs.append({"plan_line": pl, "bom_blocked": False, "part_specs": part_specs_mc})

    # Reconstruct ordered line_results matching data.plan_lines order
    ordered_lines = [line_evals_by_id[pl.plan_line_id] for pl in data.plan_lines]
    line_id_to_idx = {l.plan_line_id: idx for idx, l in enumerate(ordered_lines)}

    # 5. Seeded Vectorized Truck-Correlated Monte Carlo Simulation
    trial_matrix: np.ndarray | None = None
    line_ready_offsets: dict[str, np.ndarray] = {}
    if run_monte_carlo and ordered_lines:
        n_runs = params.mc_runs
        rng = np.random.default_rng(params.mc_seed)
        trial_matrix = np.zeros((len(ordered_lines), n_runs), dtype=float)
        horizon_grid = np.arange(0, 91, dtype=np.int32)[:, None]

        # Past lines are fixed actuals across all trials
        for idx, le in enumerate(ordered_lines):
            if le.is_past:
                trial_matrix[idx, :] = le.expected_units

        # Sample ONE arrival day-offset array per PO (truck correlation across all lines on same PO)
        po_arrival_offsets: dict[str, np.ndarray] = {}
        for po_id, meta in po_level_meta.items():
            if meta["expedited"]:
                po_arrival_offsets[po_id] = np.ones(n_runs, dtype=np.int32)
            else:
                rel_mult = overrides.vendor_reliability_mult.get(meta["vendor_id"], 1.0)
                po_arrival_offsets[po_id] = model.sample_po_offset_days(
                    rng=rng,
                    vendor_id=meta["vendor_id"],
                    promised_date=meta["promised_date"],
                    is_approved=meta["is_approved"],
                    is_partly_received=meta["is_partly_received"],
                    n_runs=n_runs,
                    reliability_mult=rel_mult,
                )

        v_pass_rate = {
            vid: vs.shrunk_pass_rate for vid, vs in model.vendor_stats.items()
        }
        iqc_offset_cache: dict[date, np.ndarray] = {}
        stp_rng = np.random.default_rng(params.mc_seed + 101)
        po_qc_pass_cache: dict[str, np.ndarray] = {}

        for spec in mc_line_specs:
            pl = spec["plan_line"]
            idx = line_id_to_idx[pl.plan_line_id]
            if spec["bom_blocked"]:
                line_ready_offsets[pl.plan_line_id] = np.full(n_runs, 10**6, dtype=np.int32)
                continue
            part_specs = spec["part_specs"]
            if not part_specs:
                trial_matrix[idx, :] = pl.planned_qty
                line_ready_offsets[pl.plan_line_id] = np.zeros(n_runs, dtype=np.int32)
                continue

            build_offset = (pl.build_date - data.as_of).days
            buildable = np.full(n_runs, pl.planned_qty, dtype=float)
            line_ready = np.zeros(n_runs, dtype=np.int32)
            for ps in part_specs:
                avail_arr = np.full(n_runs, ps["usable_now"], dtype=float)
                req_rm = pl.planned_qty * ps["qty_per_fg"]
                ev_list: list[tuple[np.ndarray, float]] = []
                max_possible = float(ps["usable_now"])

                for alloc in ps["allocs"]:
                    if alloc.get("forced_ready"):
                        gain = alloc["unrec_qty"] * model.global_pass_rate
                        avail_arr += gain
                        max_possible += alloc["unrec_qty"]
                        ev_list.append((np.ones(n_runs, dtype=np.int32), alloc["unrec_qty"]))
                        continue
                    po_id = alloc["po_id"]
                    pr = v_pass_rate.get(alloc["vendor_id"], model.global_pass_rate)
                    qc_mask = po_qc_pass_cache.get(po_id)
                    if qc_mask is None:
                        qc_mask = stp_rng.random(n_runs) < pr
                        po_qc_pass_cache[po_id] = qc_mask
                    for gdate, sqty in alloc["iqc_slices"]:
                        clr_offs = iqc_offset_cache.get(gdate)
                        if clr_offs is None:
                            clr_offs = model.sample_iqc_offset_days(rng, gdate, n_runs)
                            iqc_offset_cache[gdate] = clr_offs
                        avail_arr += (clr_offs <= build_offset) * (sqty * pr)
                        max_possible += sqty
                        ev_list.append((np.where(qc_mask, clr_offs, 10**6), sqty))
                    if alloc["unrec_qty"] > 1e-6:
                        arr_offs = po_arrival_offsets.get(po_id)
                        if arr_offs is not None:
                            avail_arr += (arr_offs <= build_offset) * (alloc["unrec_qty"] * pr)
                            max_possible += alloc["unrec_qty"]
                            ev_list.append((np.where(qc_mask, arr_offs, 10**6), alloc["unrec_qty"]))
                part_cap = np.floor((avail_arr + 1e-9) / ps["qty_per_fg"])
                np.minimum(buildable, part_cap, out=buildable)

                # Earliest day offset d in [0..90] where this part reaches full line requirement
                if ps["usable_now"] + 1e-6 >= req_rm:
                    p_ready = np.zeros(n_runs, dtype=np.int32)
                elif max_possible + 1e-6 < req_rm:
                    p_ready = np.full(n_runs, 10**6, dtype=np.int32)
                else:
                    cum = np.full((91, n_runs), ps["usable_now"], dtype=float)
                    for off_arr, gain in ev_list:
                        cum += (off_arr[None, :] <= horizon_grid) * gain
                    ok = cum + 1e-6 >= req_rm
                    p_ready = np.where(ok.any(axis=0), ok.argmax(axis=0), 10**6)
                np.maximum(line_ready, p_ready, out=line_ready)

            line_ready_offsets[pl.plan_line_id] = line_ready
            np.maximum(buildable, 0.0, out=buildable)
            trial_matrix[idx, :] = buildable
            p10, p90 = np.percentile(buildable, [10, 90])
            ordered_lines[idx].low_units = round(float(p10), 2)
            ordered_lines[idx].high_units = round(float(p90), 2)

    # 6. Aggregations (Month, Days, Orders, Products) using identical line list
    all_indices = list(range(len(ordered_lines)))
    totals = _aggregate_totals(ordered_lines, trial_matrix, all_indices, has_stock)

    # Group by day
    days_map: dict[date, list[int]] = defaultdict(list)
    for idx, le in enumerate(ordered_lines):
        days_map[le.build_date].append(idx)
    day_groups = []
    for d in sorted(days_map):
        idxs = days_map[d]
        ls = [ordered_lines[i] for i in idxs]
        ag = _aggregate_totals(ls, trial_matrix, idxs, has_stock)
        is_past_d = d < data.as_of
        short_lines = [x for x in ls if x.expected_units < x.planned_qty]
        if not short_lines:
            blk = "Completed" if is_past_d else "Ready"
            why = f"All {ag.planned_units:.0f} planned units on {d} {'completed' if is_past_d else 'ready'}."
        else:
            worst = max(short_lines, key=lambda x: x.planned_qty - x.expected_units)
            blk = worst.primary_blocker
            why = f"{len(short_lines)} of {len(ls)} lines short; top issue: {worst.so_id} {worst.fg_code} ({worst.primary_blocker})."
        day_groups.append((d, is_past_d, ag, ls, blk, why))

    # Group by order
    orders_map: dict[str, list[int]] = defaultdict(list)
    for idx, le in enumerate(ordered_lines):
        orders_map[le.so_id].append(idx)
    order_groups = []
    safe_to_promise_by_order: dict[str, tuple[date | None, str]] = {}
    for so_id in sorted(orders_map):
        idxs = orders_map[so_id]
        ls = [ordered_lines[i] for i in idxs]
        ag = _aggregate_totals(ls, trial_matrix, idxs, has_stock)
        short_lines = [x for x in ls if x.expected_units < x.planned_qty]
        if ls[0].so_status == "cancelled":
            blk = "Cancelled SO in plan"
            why = f"Sales order {so_id} is cancelled in ERP but still has {ag.planned_units:.0f} units in the production plan."
        elif not short_lines:
            blk = "Ready"
            why = f"All {ag.planned_units:.0f} planned units for {so_id} are covered."
        else:
            worst = max(short_lines, key=lambda x: x.planned_qty - x.expected_units)
            blk = worst.primary_blocker
            why = worst.why_sentence
        order_groups.append((so_id, ag, ls, blk, why))

        # Compute Safe-to-Promise date (>=90% likely fully buildable) using exact same MC draws
        future_ls = [x for x in ls if not x.is_past]
        if ls[0].so_status == "cancelled":
            safe_to_promise_by_order[so_id] = (None, "Order cancelled in ERP")
        elif any(not x.bom_approved for x in ls):
            safe_to_promise_by_order[so_id] = (None, "Blocked by pending BOM")
        elif not future_ls:
            if all(x.expected_units >= x.planned_qty for x in ls):
                safe_to_promise_by_order[so_id] = (data.as_of, "Completed prior to as-of")
            else:
                safe_to_promise_by_order[so_id] = (None, "Missed past schedule (unbuilt carryover)")
        elif not has_stock or any(x.can_build_today_units is None for x in future_ls):
            safe_to_promise_by_order[so_id] = (None, "Unknown (no stock snapshot)")
        elif all((x.can_build_today_units or 0.0) >= x.planned_qty for x in future_ls):
            safe_to_promise_by_order[so_id] = (data.as_of, "Ready today (100% stock on hand)")
        elif run_monte_carlo and line_ready_offsets:
            ord_ready = np.zeros(params.mc_runs, dtype=np.int32)
            for x in future_ls:
                l_off = line_ready_offsets.get(x.plan_line_id)
                if l_off is not None:
                    ord_ready = np.maximum(ord_ready, l_off)
            coverable_frac = float((ord_ready < 10**5).mean())
            if coverable_frac < 0.90:
                has_unpo = any(any(p.shortfall_after_po > 1e-6 for p in x.parts) for x in future_ls)
                note = "PO not raised / short open supply" if has_unpo else f"Only {coverable_frac*100:.0f}% reachable within 90d"
                safe_to_promise_by_order[so_id] = (None, note)
            else:
                p90_d = int(np.percentile(ord_ready, 90, method="higher"))
                stp_date = data.as_of + timedelta(days=p90_d)
                safe_to_promise_by_order[so_id] = (stp_date, f">=90% likely buildable by {stp_date} (+{p90_d}d)")
        else:
            safe_to_promise_by_order[so_id] = (None, "Monte Carlo disabled")

    # Group by product
    prod_map: dict[str, list[int]] = defaultdict(list)
    for idx, le in enumerate(ordered_lines):
        prod_map[le.fg_code].append(idx)
    product_groups = []
    for fg_code in sorted(prod_map):
        idxs = prod_map[fg_code]
        ls = [ordered_lines[i] for i in idxs]
        ag = _aggregate_totals(ls, trial_matrix, idxs, has_stock)
        short_lines = [x for x in ls if x.expected_units < x.planned_qty]
        if not ls[0].bom_approved:
            blk = "BOM not approved"
            why = f"{fg_code} has pending BOM approval; 0 units buildable until NPD approves."
        elif not short_lines:
            blk = "Ready"
            why = f"All {ag.planned_units:.0f} units of {fg_code} are covered."
        else:
            worst = max(short_lines, key=lambda x: x.planned_qty - x.expected_units)
            blk = worst.primary_blocker
            why = worst.why_sentence
        product_groups.append((fg_code, ag, ls, blk, why))

    # 7. Plan Integrity calculation (carried over + deferred out + cancelled SO)
    m_start, m_end = _month_bounds(data.month)
    next_month_start = m_end + timedelta(days=1)
    next_month_prefix = next_month_start.strftime("%Y-%m-")

    carried_over = [
        l for l in data.plan_lines if _so_due(l.so_id) < m_start
    ]
    deferred_out = [
        l
        for l in data.all_plan_lines
        if l.build_date.isoformat().startswith(next_month_prefix)
        and _so_due(l.so_id) <= m_end
    ]
    cancelled_lines = [
        l for l in ordered_lines if l.so_status == "cancelled"
    ]

    deferred_units = sum(l.planned_qty for l in deferred_out)
    carried_units = sum(l.planned_qty for l in carried_over)
    cancelled_units = sum(l.planned_qty for l in cancelled_lines)

    honest_denom = totals.planned_units + deferred_units
    honest_pct = round((totals.expected_units / honest_denom) * 100, 2) if honest_denom > 0 else 0.0

    active_planned = totals.planned_units - cancelled_units
    active_exp = sum(l.expected_units for l in ordered_lines if l.so_status != "cancelled")
    active_pct = round((active_exp / active_planned) * 100, 2) if active_planned > 0 else 0.0

    explanation = (
        f"Reported score ({totals.expected_pct:.1f}%) measures the {totals.planned_units:,.0f} units inside {data.month}. "
        f"However, {deferred_units:,.0f} units ({len(deferred_out)} lines) with customer due dates on or before {m_end} were deferred into {next_month_prefix[:-1]}; "
        f"counting them as unbuilt lowers the Honest Score to {honest_pct:.1f}%. "
        f"Meanwhile, {carried_units:,.0f} units ({len(carried_over)} lines) in {data.month} are already carryovers past earlier due dates."
    )

    deferred_detail: list[dict[str, Any]] = []
    for dl in deferred_out:
        _, dl_cust_name, _, dl_due, _ = _order_meta(dl.so_id)
        dl_price = data.so_line_prices.get((dl.so_id, dl.fg_code))
        deferred_detail.append(
            {
                "plan_line_id": dl.plan_line_id,
                "so_id": dl.so_id,
                "customer_name": dl_cust_name,
                "fg_code": dl.fg_code,
                "original_due_date": dl_due,
                "moved_to_date": dl.build_date,
                "planned_qty": round(dl.planned_qty, 2),
                "value_inr": round(dl.planned_qty * dl_price, 2) if dl_price is not None else None,
                "has_unknown_price": dl_price is None,
            }
        )
    deferred_detail.sort(
        key=lambda x: (x["original_due_date"], x["so_id"], x["moved_to_date"], x["fg_code"])
    )

    plan_integrity = PlanIntegrityResult(
        reported_score_pct=totals.expected_pct,
        honest_score_pct=honest_pct,
        reported_planned_units=round(totals.planned_units, 2),
        deferred_out_units=round(deferred_units, 2),
        deferred_out_lines=len(deferred_out),
        carried_over_units=round(carried_units, 2),
        carried_over_lines=len(carried_over),
        cancelled_so_units=round(cancelled_units, 2),
        cancelled_so_lines=len(cancelled_lines),
        active_so_score_pct=active_pct,
        carryover_catchup_built_units=round(carryover_catchup_built, 2),
        explanation=explanation,
        deferred_out_detail=deferred_detail,
    )

    past_planned = sum(l.planned_qty for l in ordered_lines if l.is_past)
    future_planned = sum(l.planned_qty for l in ordered_lines if not l.is_past)
    future_exp = sum(l.expected_units for l in ordered_lines if not l.is_past)

    return ReadinessResult(
        as_of=data.as_of,
        month=data.month,
        snapshot_date=data.snapshot_date,
        has_snapshot=has_stock,
        past_built_against_plan=round(matched_actuals_total, 2),
        past_planned_units=round(past_planned, 2),
        carryover_catchup_built=round(carryover_catchup_built, 2),
        future_planned_units=round(future_planned, 2),
        future_expected_units=round(future_exp, 2),
        totals=totals,
        line_results=ordered_lines,
        day_groups=day_groups,
        order_groups=order_groups,
        product_groups=product_groups,
        plan_integrity=plan_integrity,
        supplier_model=model,
        po_state=po_level_meta,
        unknown_price_lines=unknown_price_lines_count,
        pending_bom_lines=pending_bom_lines_count,
        waiting_iqc_receipts=waiting_iqc_receipts_count,
        unapproved_open_pos=len(unapproved_open_pos_set),
        safe_to_promise_by_order=safe_to_promise_by_order,
    )
