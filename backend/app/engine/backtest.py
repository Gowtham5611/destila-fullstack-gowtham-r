from collections import defaultdict
from dataclasses import dataclass, replace
from datetime import date
from typing import Any

from app.engine.readiness import ReadinessResult, evaluate_readiness
from app.engine.supplier_model import build_supplier_model
from app.engine.types import EngineData, ScoreParameters


@dataclass
class ModelEvalSummary:
    model_name: str
    description: str
    predicted_units: float
    actual_units: float
    planned_units: float
    predicted_pct: float
    actual_pct: float
    month_bias_pts: float
    line_mae_pts: float
    line_weighted_mae_pts: float
    order_mae_pts: float
    order_weighted_mae_pts: float
    product_mae_pts: float
    day_mae_pts: float
    reliability_buckets: list[dict[str, Any]]
    top_misses: list[dict[str, Any]]


def _allocate_actuals_for_eval(
    data: EngineData,
    eval_end_date: date,
    month: str,
    full_actuals: list[Any],
) -> dict[str, float]:
    """Allocate actuals in target month (<= eval_end_date) deterministically to plan lines."""
    month_prefix = f"{month}-"
    act_by_sf: dict[tuple[str, str], float] = defaultdict(float)
    for a in full_actuals:
        if a.build_date <= eval_end_date and a.build_date.isoformat().startswith(month_prefix):
            act_by_sf[(a.so_id, a.fg_code)] += a.built_qty

    lines_by_sf: dict[tuple[str, str], list[Any]] = defaultdict(list)
    for pl in data.plan_lines:
        if pl.build_date <= eval_end_date:
            lines_by_sf[(pl.so_id, pl.fg_code)].append(pl)

    out: dict[str, float] = {}
    for sf_key, lines in lines_by_sf.items():
        rem = act_by_sf.get(sf_key, 0.0)
        for l in sorted(lines, key=lambda x: (x.build_date, x.plan_line_id)):
            take = min(l.planned_qty, rem)
            out[l.plan_line_id] = take
            rem -= take
    return out


def _evaluate_v0_naive(data: EngineData, eval_end_date: date) -> dict[str, float]:
    """v0 baseline: clean stock + approved POs assumed 100% on promised date (no vendor delay or IQC risk)."""
    reserved = dict(data.reserved_stock)
    free = dict(data.free_stock)

    # Apply same missing-snapshot ledger and Kanban identification as v1 so v0 vs v1 isolates PO risk modeling
    snap_rms: set[str] = {rm for rm, _ in data.reserved_stock} | set(data.free_stock)
    pol_by_id_all = {pl.po_line_id: pl for pl in data.purchase_order_lines}
    all_bom_rms = {b.rm_code for items in data.bom_by_fg.values() for b in items if b.bom_status == "approved"}
    missing_snap_rms = all_bom_rms - snap_rms if data.has_snapshot else set()
    if missing_snap_rms:
        for r in data.receipts:
            qc = data.quality_checks.get(r.receipt_id)
            if qc is None:
                continue
            pl_info = pol_by_id_all.get(r.po_line_id)
            po_info = data.purchase_orders.get(pl_info.po_id) if pl_info else None
            if pl_info and po_info and pl_info.rm_code in missing_snap_rms:
                if po_info.so_id:
                    k = (pl_info.rm_code, po_info.so_id)
                    reserved[k] = reserved.get(k, 0.0) + qc.qty_passed
                else:
                    free[pl_info.rm_code] = free.get(pl_info.rm_code, 0.0) + qc.qty_passed
        for act in data.actuals:
            for b in data.bom_by_fg.get(act.fg_code, []):
                if b.bom_status == "approved" and b.rm_code in missing_snap_rms:
                    need = act.built_qty * b.qty_per_fg
                    k = (b.rm_code, act.so_id)
                    if k in reserved:
                        used = min(need, reserved[k])
                        reserved[k] -= used
                        need -= used
                    if need > 0 and b.rm_code in free:
                        free[b.rm_code] = max(0.0, free[b.rm_code] - need)

    rms_with_pos = {pl.rm_code for pl in data.purchase_order_lines}
    kanban_rms = {rm: qty for rm, qty in free.items() if rm not in rms_with_pos and qty >= 1000.0}
    kanban_wk: dict[str, int] = {}

    rec_passed_by_pol: dict[str, float] = defaultdict(float)
    for r in data.receipts:
        qc = data.quality_checks.get(r.receipt_id)
        if qc:
            rec_passed_by_pol[r.po_line_id] += qc.qty_passed

    pol_rem: list[dict[str, Any]] = []
    for pol in data.purchase_order_lines:
        po = data.purchase_orders.get(pol.po_id)
        if not po or po.approved_at is None:
            continue
        out = max(0.0, pol.qty - rec_passed_by_pol.get(pol.po_line_id, 0.0))
        if out > 0:
            pol_rem.append(
                {
                    "rm_code": pol.rm_code,
                    "so_id": po.so_id,
                    "promised_date": pol.promised_date,
                    "rem": out,
                }
            )

    def _so_due(so_id: str) -> date:
        so = data.sales_orders.get(so_id)
        return so[1] if so else date(2099, 12, 31)

    sorted_lines = sorted(
        [l for l in data.plan_lines if l.build_date <= eval_end_date],
        key=lambda x: (_so_due(x.so_id), x.build_date, x.so_id, x.plan_line_id),
    )

    pred_by_line: dict[str, float] = {}
    for pl in sorted_lines:
        boms = data.bom_by_fg.get(pl.fg_code, [])
        if not boms or any(b.bom_status != "approved" for b in boms):
            pred_by_line[pl.plan_line_id] = 0.0
            continue
        caps = []
        for b in boms:
            req = pl.planned_qty * b.qty_per_fg
            res = reserved.get((b.rm_code, pl.so_id), 0.0)
            used_r = min(req, res)
            reserved[(b.rm_code, pl.so_id)] = res - used_r
            if b.rm_code in kanban_rms:
                wk = pl.build_date.isocalendar()[1]
                if kanban_wk.get(b.rm_code) != wk:
                    free[b.rm_code] = max(free.get(b.rm_code, 0.0), kanban_rms[b.rm_code])
                    kanban_wk[b.rm_code] = wk
            fr = free.get(b.rm_code, 0.0)
            used_f = min(req - used_r, fr)
            free[b.rm_code] = fr - used_f
            avail = used_r + used_f
            rem = max(0.0, req - avail)
            for st in pol_rem:
                if rem <= 1e-6:
                    break
                if st["rm_code"] == b.rm_code and st["so_id"] in (pl.so_id, None) and st["promised_date"] <= pl.build_date:
                    take = min(rem, st["rem"])
                    st["rem"] -= take
                    avail += take
                    rem -= take
            caps.append(min(pl.planned_qty, float(int(avail // b.qty_per_fg))))
        pred_by_line[pl.plan_line_id] = min(caps) if caps else pl.planned_qty
    return pred_by_line


def _score_predictions(
    model_name: str,
    description: str,
    data: EngineData,
    eval_end_date: date,
    pred_by_line: dict[str, float],
    actual_by_line: dict[str, float],
) -> ModelEvalSummary:
    lines = [l for l in data.plan_lines if l.build_date <= eval_end_date]
    total_planned = sum(l.planned_qty for l in lines)
    total_pred = sum(pred_by_line.get(l.plan_line_id, 0.0) for l in lines)
    total_act = sum(actual_by_line.get(l.plan_line_id, 0.0) for l in lines)
    pred_pct = (total_pred / total_planned * 100) if total_planned else 0.0
    act_pct = (total_act / total_planned * 100) if total_planned else 0.0

    # Line MAE & weighted MAE
    line_errs = []
    line_w_errs = []
    for l in lines:
        p_pct = (pred_by_line.get(l.plan_line_id, 0.0) / l.planned_qty * 100) if l.planned_qty else 0.0
        a_pct = (actual_by_line.get(l.plan_line_id, 0.0) / l.planned_qty * 100) if l.planned_qty else 0.0
        line_errs.append(abs(p_pct - a_pct))
        line_w_errs.append(abs(p_pct - a_pct) * l.planned_qty)

    # Order MAE & misses
    by_order: dict[str, list[Any]] = defaultdict(list)
    by_prod: dict[str, list[Any]] = defaultdict(list)
    by_day: dict[date, list[Any]] = defaultdict(list)
    for l in lines:
        by_order[l.so_id].append(l)
        by_prod[l.fg_code].append(l)
        by_day[l.build_date].append(l)

    def _group_mae(groups: dict[Any, list[Any]]) -> tuple[float, float]:
        errs = []
        w_errs = []
        tot_w = 0.0
        for ls in groups.values():
            pq = sum(x.planned_qty for x in ls)
            pr = sum(pred_by_line.get(x.plan_line_id, 0.0) for x in ls)
            ac = sum(actual_by_line.get(x.plan_line_id, 0.0) for x in ls)
            if pq > 0:
                e = abs(pr / pq * 100 - ac / pq * 100)
                errs.append(e)
                w_errs.append(e * pq)
                tot_w += pq
        return (sum(errs) / len(errs) if errs else 0.0, sum(w_errs) / tot_w if tot_w else 0.0)

    ord_mae, ord_w_mae = _group_mae(by_order)
    prod_mae, _ = _group_mae(by_prod)
    day_mae, _ = _group_mae(by_day)

    # Reliability curve (5 buckets on line-level predicted %)
    buckets = [(0, 20), (20, 40), (40, 60), (60, 80), (80, 101)]
    rel_out = []
    for lo, hi in buckets:
        in_b = []
        for l in lines:
            if l.planned_qty <= 0:
                continue
            pp = pred_by_line.get(l.plan_line_id, 0.0) / l.planned_qty * 100
            ap = actual_by_line.get(l.plan_line_id, 0.0) / l.planned_qty * 100
            if lo <= pp < hi:
                in_b.append((pp, ap, l.planned_qty))
        label = f"{lo}-{min(hi, 100)}%"
        if in_b:
            w_tot = sum(x[2] for x in in_b)
            mean_p = sum(x[0] * x[2] for x in in_b) / w_tot
            mean_a = sum(x[1] * x[2] for x in in_b) / w_tot
        else:
            mean_p = None
            mean_a = None
        rel_out.append(
            {
                "bucket": label,
                "count": len(in_b),
                "mean_predicted_pct": round(mean_p, 1) if mean_p is not None else None,
                "mean_actual_pct": round(mean_a, 1) if mean_a is not None else None,
            }
        )

    # Top order-level misses
    misses: list[dict[str, Any]] = []
    for so_id, ls in by_order.items():
        pq = sum(x.planned_qty for x in ls)
        pr = sum(pred_by_line.get(x.plan_line_id, 0.0) for x in ls)
        ac = sum(actual_by_line.get(x.plan_line_id, 0.0) for x in ls)
        cust_id = data.sales_orders[so_id][0] if so_id in data.sales_orders else ""
        cust_name = data.customers[cust_id][0] if cust_id in data.customers else cust_id
        misses.append(
            {
                "so_id": so_id,
                "customer_name": cust_name,
                "planned_units": round(pq, 1),
                "predicted_units": round(pr, 1),
                "actual_units": round(ac, 1),
                "error_units": round(pr - ac, 1),
                "abs_error_units": round(abs(pr - ac), 1),
                "predicted_pct": round(pr / pq * 100, 1) if pq else 0.0,
                "actual_pct": round(ac / pq * 100, 1) if pq else 0.0,
            }
        )
    misses.sort(key=lambda x: -x["abs_error_units"])

    return ModelEvalSummary(
        model_name=model_name,
        description=description,
        predicted_units=round(total_pred, 1),
        actual_units=round(total_act, 1),
        planned_units=round(total_planned, 1),
        predicted_pct=round(pred_pct, 2),
        actual_pct=round(act_pct, 2),
        month_bias_pts=round(pred_pct - act_pct, 2),
        line_mae_pts=round(sum(line_errs) / len(line_errs) if line_errs else 0.0, 2),
        line_weighted_mae_pts=round(sum(line_w_errs) / total_planned if total_planned else 0.0, 2),
        order_mae_pts=round(ord_mae, 2),
        order_weighted_mae_pts=round(ord_w_mae, 2),
        product_mae_pts=round(prod_mae, 2),
        day_mae_pts=round(day_mae, 2),
        reliability_buckets=rel_out,
        top_misses=misses[:8],
    )


def fit_calibration_on_history(
    train_datasets: list[tuple[EngineData, date, list[Any]]],
) -> ScoreParameters:
    """Grid-search calibration parameters strictly on prior completed month(s) (never test month)."""
    best_params = ScoreParameters()
    best_loss = float("inf")

    # Precompute base supplier models and actuals once per training month
    prepared = []
    for d, end_d, full_acts in train_datasets:
        base_model = build_supplier_model(d, ScoreParameters())
        act_map = _allocate_actuals_for_eval(d, end_d, d.month, full_acts)
        prepared.append((d, end_d, base_model, act_map))

    for gamma in (0.85, 1.0, 1.2, 1.45):
        for unapp_conv in (0.25, 0.45, 0.65):
            for stale_decay in (0.02, 0.04):
                p = ScoreParameters(
                    prob_calibration_gamma=gamma,
                    unapproved_conversion=unapp_conv,
                    stale_overdue_decay=stale_decay,
                    mc_runs=1,
                )
                loss = 0.0
                for d, end_d, base_model, act_map in prepared:
                    m = replace(base_model, params=p, _po_prob_cache={}, _iqc_prob_cache={})
                    res = evaluate_readiness(d, params=p, run_monte_carlo=False, supplier_model=m)
                    pred_map = {l.plan_line_id: l.expected_units for l in res.line_results if l.build_date <= end_d}
                    summary = _score_predictions("cal", "", d, end_d, pred_map, act_map)
                    loss += abs(summary.month_bias_pts) + 0.5 * summary.order_weighted_mae_pts
                if loss < best_loss:
                    best_loss = loss
                    best_params = ScoreParameters(
                        prob_calibration_gamma=gamma,
                        unapproved_conversion=unapp_conv,
                        stale_overdue_decay=stale_decay,
                    )
    return best_params


def run_backtest_eval(
    test_data: EngineData,
    eval_end_date: date,
    full_actuals: list[Any],
    calibrated_params: ScoreParameters,
) -> dict[str, Any]:
    act_map = _allocate_actuals_for_eval(test_data, eval_end_date, test_data.month, full_actuals)

    v0_map = _evaluate_v0_naive(test_data, eval_end_date)
    v1_res: ReadinessResult = evaluate_readiness(test_data, params=ScoreParameters(), run_monte_carlo=False)
    v1_map = {l.plan_line_id: l.expected_units for l in v1_res.line_results if l.build_date <= eval_end_date}

    v2_res: ReadinessResult = evaluate_readiness(test_data, params=calibrated_params, run_monte_carlo=False)
    v2_map = {l.plan_line_id: l.expected_units for l in v2_res.line_results if l.build_date <= eval_end_date}

    m0 = _score_predictions(
        "v0 (Baseline Coverage)",
        "Stock + approved POs assumed 100% on promised date (no vendor delay or IQC risk).",
        test_data,
        eval_end_date,
        v0_map,
        act_map,
    )
    m1 = _score_predictions(
        "v1 (Empirical Risk Model)",
        "Empirical Bayes vendor/lane delay CDF, conditional survival on PO age, stage & quality pass rate.",
        test_data,
        eval_end_date,
        v1_map,
        act_map,
    )
    m2 = _score_predictions(
        "v2 (Calibrated on Prior Month)",
        f"v1 with parameters fitted out-of-sample on prior month(s): gamma={calibrated_params.prob_calibration_gamma}, unapproved={calibrated_params.unapproved_conversion}, stale_decay={calibrated_params.stale_overdue_decay}.",
        test_data,
        eval_end_date,
        v2_map,
        act_map,
    )

    return {
        "as_of": test_data.as_of.isoformat(),
        "month": test_data.month,
        "eval_end_date": eval_end_date.isoformat(),
        "calibrated_params": {
            "prob_calibration_gamma": calibrated_params.prob_calibration_gamma,
            "unapproved_conversion": calibrated_params.unapproved_conversion,
            "stale_overdue_decay": calibrated_params.stale_overdue_decay,
        },
        "models": [m0.__dict__, m1.__dict__, m2.__dict__],
    }
