import gzip
import hashlib
import json
import time as pytime
from collections import defaultdict
from collections.abc import Callable
from datetime import date, timedelta
from typing import Any

from fastapi import APIRouter, HTTPException, Query, Request, Response
from sqlalchemy import text
from sqlalchemy.engine import Engine
from sqlalchemy.orm import Session
from starlette.concurrency import run_in_threadpool

from app.api.schemas import (
    ChaseActionOut,
    DashboardResponse,
    DataConfidenceBadge,
    DaySummaryOut,
    OrderSummaryOut,
    PartStatusOut,
    PlanIntegritySummary,
    PlanLineOut,
    ProductSummaryOut,
    ReadinessMetrics,
    SimulateRequest,
    SimulateResponse,
)
from app.cache import PARAMS_VERSION, readiness_cache
from app.config import settings
from app.db.models import ValueChainInboxItem
from app.db.session import SessionLocal, get_db
from app.engine.backtest import fit_calibration_on_history, run_backtest_eval
from app.engine.chase import ChaseAction, compute_chase_list
from app.engine.inbox_reconcile import (
    INBOX_STAGE_ORDER,
    normalize_inbox_stage,
    order_stage_counts,
    reconcile_inbox,
)
from app.engine.readiness import AggregateTotals, LineEval, ReadinessResult, evaluate_readiness
from app.engine.types import ActualItem, SimulationOverrides, bundle_to_engine_data
from app.repositories.as_of_repo import AsOfRepository

router = APIRouter()

# Backwards-compatible alias cleared by tests when using fresh :memory: DBs
class _EvalCacheProxy:
    def clear(self) -> None:
        readiness_cache.clear(clear_disk=False)


_EVAL_CACHE = _EvalCacheProxy()

_METRICS: dict[str, Any] = {
    "requests_total": 0,
    "errors_total": 0,
    "latency_ms_sum": 0.0,
    "by_endpoint": defaultdict(lambda: {"count": 0, "errors": 0, "latency_ms_sum": 0.0}),
}


def record_http_metric(path: str, status_code: int, duration_ms: float) -> None:
    _METRICS["requests_total"] += 1
    _METRICS["latency_ms_sum"] += duration_ms
    ep = _METRICS["by_endpoint"][path]
    ep["count"] += 1
    ep["latency_ms_sum"] += duration_ms
    if status_code >= 500:
        _METRICS["errors_total"] += 1
        ep["errors"] += 1


def _parse_as_of(as_of: str | None) -> date:
    s = as_of or settings.default_as_of
    try:
        return date.fromisoformat(s)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=f"Invalid as_of date: {s}") from exc


def _default_month(as_of_d: date, month: str | None) -> str:
    return month or as_of_d.strftime("%Y-%m")


def _to_metrics(ag: AggregateTotals) -> ReadinessMetrics:
    return ReadinessMetrics(
        planned_units=ag.planned_units,
        can_build_today_units=ag.can_build_today_units,
        expected_units=ag.expected_units,
        low_units=ag.low_units,
        high_units=ag.high_units,
        can_build_today_pct=ag.can_build_today_pct,
        expected_pct=ag.expected_pct,
        low_pct=ag.low_pct,
        high_pct=ag.high_pct,
        planned_value_inr=ag.planned_value_inr,
        value_at_risk_inr=ag.value_at_risk_inr,
        unknown_price_units=ag.unknown_price_units,
        has_unknown_price=ag.has_unknown_price,
    )


def _to_action_out(a: ChaseAction) -> ChaseActionOut:
    return ChaseActionOut(
        action_id=a.action_id,
        rank=a.rank,
        action_type=a.action_type,
        title=a.title,
        target_key=a.target_key,
        rm_code=a.rm_code,
        rm_name=a.rm_name,
        po_id=a.po_id,
        vendor_id=a.vendor_id,
        vendor_name=a.vendor_name,
        owner=a.owner,
        owner_role=a.owner_role,
        days_stuck=a.days_stuck,
        earliest_build_date=a.earliest_build_date,
        affected_orders_count=a.affected_orders_count,
        affected_orders=a.affected_orders,
        units_unlocked=a.units_unlocked,
        readiness_points_unlocked=a.readiness_points_unlocked,
        value_unlocked_inr=a.value_unlocked_inr,
        urgency_weight=a.urgency_weight,
        recoverability=a.recoverability,
        rank_score=a.rank_score,
        confidence=a.confidence,
        why_ranked=a.why_ranked,
        po_qty=a.po_qty,
        promised_date=a.promised_date,
        days_past_promise=a.days_past_promise,
        call_message=a.call_message,
    )


def _to_line_out(l: LineEval, include_parts: bool = False) -> PlanLineOut:
    parts_out = (
        [
            PartStatusOut(
                rm_code=p.rm_code,
                rm_name=p.rm_name,
                uom=p.uom,
                qty_per_fg=p.qty_per_fg,
                required_qty=p.required_qty,
                reserved_stock_used=p.reserved_stock_used,
                free_stock_used=p.free_stock_used,
                usable_now=p.usable_now,
                in_iqc_qty=p.in_iqc_qty,
                incoming_expected=p.incoming_expected,
                shortfall_after_po=p.shortfall_after_po,
                bom_status=p.bom_status,
                stage=p.stage,
                owner=p.owner,
                limiting_factor=p.limiting_factor,
                po_links=p.po_links,
                reason=p.reason,
            )
            for p in l.parts
        ]
        if include_parts
        else []
    )
    return PlanLineOut(
        plan_line_id=l.plan_line_id,
        build_date=l.build_date,
        so_id=l.so_id,
        customer_name=l.customer_name,
        fg_code=l.fg_code,
        fg_name=l.fg_name,
        is_past=l.is_past,
        planned_qty=l.planned_qty,
        actual_built_qty=l.actual_built_qty,
        can_build_today_units=l.can_build_today_units,
        expected_units=l.expected_units,
        low_units=l.low_units,
        high_units=l.high_units,
        order_value_inr=l.order_value_inr,
        value_at_risk_inr=l.value_at_risk_inr,
        so_status=l.so_status,
        primary_blocker=l.primary_blocker,
        why_sentence=l.why_sentence,
        parts=parts_out,
    )


def _db_scope(db: Session) -> tuple[str, bool]:
    bind = db.get_bind()
    if isinstance(bind, Engine):
        url_s = str(bind.url)
    elif bind is not None:
        url_s = str(bind.engine.url)
    else:
        url_s = "unknown"
    is_mem = ":memory:" in url_s
    return (f"mem:{id(bind)}" if is_mem else url_s), not is_mem


def _get_eval(
    db: Session, as_of_d: date, month_s: str, with_chase: bool = True
) -> tuple[ReadinessResult, list[ChaseAction], Any]:
    db_sig, persist = _db_scope(db)
    key = ("eval", db_sig, as_of_d.isoformat(), month_s, PARAMS_VERSION)

    def _compute():
        repo = AsOfRepository(db)
        bundle = repo.get_snapshot_bundle(as_of=as_of_d, month=month_s)
        data = bundle_to_engine_data(bundle, month_s)
        res = evaluate_readiness(data, run_monte_carlo=True)
        actions = compute_chase_list(data, res)
        return res, actions, data

    return readiness_cache.get_or_compute(key, _compute, persist_disk=persist)


def _confidence_badge(res: ReadinessResult) -> DataConfidenceBadge:
    score = 100.0
    if not res.has_snapshot:
        score -= 40.0
    elif res.snapshot_date and (res.as_of - res.snapshot_date).days > 2:
        score -= 10.0
    if res.unknown_price_lines > 0:
        score -= 8.0
    if res.pending_bom_lines > 0:
        score -= 7.0
    if res.waiting_iqc_receipts > 0:
        score -= 5.0
    if res.unapproved_open_pos > 0:
        score -= 5.0
    score = max(20.0, score)
    level = "High" if score >= 85 else ("Medium" if score >= 65 else "Low")
    snap_txt = f"Stock snapshot {res.snapshot_date}" if res.has_snapshot else "No stock snapshot <= as_of (Unknown)"
    summary = (
        f"{snap_txt}; {res.unknown_price_lines} plan line(s) missing price; "
        f"{res.pending_bom_lines} pending-BOM line(s); {res.waiting_iqc_receipts} receipt(s) waiting quality check; "
        f"{res.unapproved_open_pos} unapproved open PO(s)."
    )
    return DataConfidenceBadge(
        level=level,
        score_pct=round(score, 1),
        snapshot_date=res.snapshot_date,
        has_snapshot=res.has_snapshot,
        unknown_price_lines=res.unknown_price_lines,
        pending_bom_lines=res.pending_bom_lines,
        waiting_iqc_receipts=res.waiting_iqc_receipts,
        unapproved_open_pos=res.unapproved_open_pos,
        summary=summary,
    )


def _encode_pair(obj: Any) -> tuple[bytes, bytes]:
    raw = json.dumps(obj, default=str).encode("utf-8")
    gz = gzip.compress(raw, compresslevel=4)
    return raw, gz


def _respond_pair(request: Request | None, pair: tuple[bytes, bytes], headers: dict[str, str]) -> Response:
    raw, gz = pair
    if request is not None and len(raw) >= 500 and "gzip" in (request.headers.get("accept-encoding") or "").lower():
        return Response(
            content=gz,
            media_type="application/json",
            headers={**headers, "Content-Encoding": "gzip", "Vary": "Accept-Encoding"},
        )
    return Response(content=raw, media_type="application/json", headers=headers)


def _warm_http_entry(db: Session, cache_key: tuple[Any, ...], builder: Callable[[Session], Any]) -> None:
    db_sig, _ = _db_scope(db)
    readiness_cache.get_or_compute(
        ("http_gz", db_sig, *cache_key, PARAMS_VERSION),
        lambda: _encode_pair(builder(db)),
        persist_disk=False,
    )


async def _async_cached_json(
    request: Request,
    cache_key: tuple[Any, ...],
    builder: Callable[[Session], Any],
    *,
    use_etag: bool = True,
) -> Response:
    override = request.app.dependency_overrides.get(get_db)
    if override is None:
        db_sig = settings.database_url
        etag = f'W/"{hashlib.sha256((PARAMS_VERSION + ":" + db_sig + ":" + "|".join(map(str, cache_key))).encode()).hexdigest()[:16]}"'
        headers = {"ETag": etag, "Cache-Control": "public, max-age=60"} if use_etag else {}
        if use_etag and request.headers.get("if-none-match") == etag:
            return Response(status_code=304, headers=headers)
        full_key = ("http_gz", db_sig, *cache_key, PARAMS_VERSION)
        pair = readiness_cache.try_get(full_key)
        if pair is not None:
            return _respond_pair(request, pair, headers)

        def _miss() -> tuple[bytes, bytes]:
            db = SessionLocal()
            try:
                return readiness_cache.get_or_compute(full_key, lambda: _encode_pair(builder(db)), persist_disk=False)
            finally:
                db.close()

        pair = await run_in_threadpool(_miss)
        return _respond_pair(request, pair, headers)

    # Test override path (preserves :memory: DB isolation across tests)
    def _with_override() -> tuple[int, tuple[bytes, bytes] | None, dict[str, str]]:
        gen = override()
        db = next(gen)
        try:
            db_sig, _ = _db_scope(db)
            etag = f'W/"{hashlib.sha256((PARAMS_VERSION + ":" + db_sig + ":" + "|".join(map(str, cache_key))).encode()).hexdigest()[:16]}"'
            headers = {"ETag": etag, "Cache-Control": "public, max-age=60"} if use_etag else {}
            if use_etag and request.headers.get("if-none-match") == etag:
                return 304, None, headers
            full_key = ("http_gz", db_sig, *cache_key, PARAMS_VERSION)
            pair = readiness_cache.get_or_compute(full_key, lambda: _encode_pair(builder(db)), persist_disk=False)
            return 200, pair, headers
        finally:
            try:
                next(gen, None)
            except StopIteration:
                pass

    status, pair, headers = await run_in_threadpool(_with_override)
    if status == 304 or pair is None:
        return Response(status_code=304, headers=headers)
    return _respond_pair(request, pair, headers)


def warm_startup_caches(db: Session) -> dict[str, Any]:
    """Warm core (as_of, month) evaluations, back-test, and inbox reconciliation at startup."""
    t0 = pytime.perf_counter()
    targets = [
        (date(2026, 12, 15), "2026-12"),
        (date(2026, 11, 1), "2026-11"),
        (date(2026, 12, 1), "2026-12"),
        (date(2026, 12, 15), "2027-01"),
    ]
    for as_of_d, m in targets:
        _get_eval(db, as_of_d, m, with_chase=True)
    _compute_backtest_cached(db)
    _get_inbox_reconciliation(db)
    # Pre-warm serialized JSON + gzip HTTP payloads
    _warm_http_entry(db, ("dashboard", "2026-12-15", "2026-12"), lambda s: _build_dashboard(s, date(2026, 12, 15), "2026-12"))
    _warm_http_entry(db, ("readiness_days", "2026-12-15", "2026-12", "*"), lambda s: _build_readiness_days(s, date(2026, 12, 15), "2026-12", None))
    _warm_http_entry(db, ("orders", "2026-12-15", "2026-12", 50, 0), lambda s: _build_orders(s, date(2026, 12, 15), "2026-12", 50, 0))
    _warm_http_entry(db, ("actions", "2026-12-15", "2026-12", "*", "*", 50, 0), lambda s: _build_actions(s, date(2026, 12, 15), "2026-12", None, None, 50, 0))
    _warm_http_entry(db, ("inbox", "2026-12-15", "*", "*", "*", "*", "*", "*", 100, 0), lambda s: _build_inbox(s, date(2026, 12, 15), None, None, None, None, None, None, 100, 0))
    _warm_http_entry(db, ("suppliers", "2026-12-15", "2026-12"), lambda s: _build_suppliers(s, date(2026, 12, 15), "2026-12"))
    _warm_http_entry(db, ("dq", "2026-12-15", "2026-12"), lambda s: _build_data_quality(s, date(2026, 12, 15), "2026-12"))
    _warm_http_entry(db, ("backtest", "2026-12-15"), lambda s: _build_backtest(s, "2026-12-15"))
    _warm_http_entry(db, ("diff", "2026-12-14", "2026-12-15", "2026-12"), lambda s: _build_diff(s, date(2026, 12, 14), date(2026, 12, 15), "2026-12"))
    _warm_http_entry(db, ("alloc_compare", "2026-12-15", "2026-12"), lambda s: _build_allocation_compare(s, date(2026, 12, 15), "2026-12"))
    _warm_http_entry(db, ("start_now", "2026-12-15", "2027-01"), lambda s: _build_start_now(s, date(2026, 12, 15), "2027-01"))
    def _trend_fn(a: date, m: str) -> Callable[[Session], Any]:
        return lambda s: _build_readiness_trend(s, a, m)

    for tr_as_of, tr_m in targets:
        _warm_http_entry(db, ("trend", tr_as_of.isoformat(), tr_m), _trend_fn(tr_as_of, tr_m))
    _warm_http_entry(db, ("sim_json", SimulateRequest(as_of=date(2026, 12, 15), month="2026-12", approve_po_ids=["PO-4785"]).model_dump_json()), lambda s: _build_simulate(s, SimulateRequest(as_of=date(2026, 12, 15), month="2026-12", approve_po_ids=["PO-4785"])))
    return {"warmed_ms": round((pytime.perf_counter() - t0) * 1000, 1), "cache": readiness_cache.stats()}


@router.get("/health")
async def health(request: Request) -> dict[str, Any]:
    def _check() -> dict[str, Any]:
        override = request.app.dependency_overrides.get(get_db)
        gen = override() if override is not None else None
        db = next(gen) if gen is not None else SessionLocal()
        db_ok = True
        months: list[str] = []
        try:
            db.execute(text("SELECT 1"))
            months = AsOfRepository(db).get_available_months()
        except Exception:
            db_ok = False
        finally:
            if gen is not None:
                next(gen, None)
            else:
                db.close()
        return {
            "status": "ok" if db_ok else "degraded",
            "db_ok": db_ok,
            "cache": readiness_cache.stats(),
            "default_as_of": settings.default_as_of,
            "available_months": months,
        }

    return await run_in_threadpool(_check)


@router.get("/metrics")
def metrics() -> dict[str, Any]:
    avg_ms = (
        round(_METRICS["latency_ms_sum"] / _METRICS["requests_total"], 2)
        if _METRICS["requests_total"] > 0
        else 0.0
    )
    return {
        "requests_total": _METRICS["requests_total"],
        "errors_total": _METRICS["errors_total"],
        "avg_latency_ms": avg_ms,
        "cache": readiness_cache.stats(),
        "by_endpoint": {
            k: {
                "count": v["count"],
                "errors": v["errors"],
                "avg_ms": round(v["latency_ms_sum"] / v["count"], 2) if v["count"] else 0.0,
            }
            for k, v in sorted(_METRICS["by_endpoint"].items())
        },
    }


def _build_dashboard(db: Session, as_of_d: date, month_s: str) -> dict[str, Any]:
    repo = AsOfRepository(db)
    res, actions, _ = _get_eval(db, as_of_d, month_s, with_chase=True)
    m = _to_metrics(res.totals)

    if m.value_at_risk_inr is not None:
        risk_str = (
            f"Rs {m.value_at_risk_inr / 1e7:,.2f} Cr"
            if m.value_at_risk_inr >= 1e7
            else f"Rs {m.value_at_risk_inr / 1e5:,.1f} L"
        )
    else:
        risk_str = "Unknown Rs"
    unk_note = " (excludes orders with Unknown price)" if m.has_unknown_price else ""
    headline = (
        f"About {m.expected_pct:.0f}% of {month_s}'s plan (likely range {m.low_pct:.0f}–{m.high_pct:.0f}%) "
        f"can be built on time. This month's plan: {risk_str} of customer orders at risk{unk_note}."
    )

    days_out = [
        DaySummaryOut(
            build_date=d,
            is_past=is_p,
            metrics=_to_metrics(ag),
            line_count=len(ls),
            primary_blocker=blk,
            why_sentence=why,
        )
        for d, is_p, ag, ls, blk, why in res.day_groups
    ]
    orders_out = [
        OrderSummaryOut(
            so_id=so_id,
            customer_id=ls[0].customer_id,
            customer_name=ls[0].customer_name,
            customer_segment=ls[0].customer_segment,
            due_date=ls[0].due_date,
            so_status=ls[0].so_status,
            metrics=_to_metrics(ag),
            line_count=len(ls),
            products=sorted({x.fg_code for x in ls}),
            primary_blocker=blk,
            why_sentence=why,
            safe_to_promise_date=res.safe_to_promise_by_order.get(so_id, (None, ""))[0],
            safe_to_promise_note=res.safe_to_promise_by_order.get(so_id, (None, ""))[1],
        )
        for so_id, ag, ls, blk, why in res.order_groups
    ]
    prods_out = [
        ProductSummaryOut(
            fg_code=fg_code,
            fg_name=ls[0].fg_name,
            category=ls[0].fg_category,
            bom_approved=ls[0].bom_approved,
            metrics=_to_metrics(ag),
            line_count=len(ls),
            orders=sorted({x.so_id for x in ls}),
            primary_blocker=blk,
            why_sentence=why,
        )
        for fg_code, ag, ls, blk, why in res.product_groups
    ]

    pi = res.plan_integrity
    return DashboardResponse(
        as_of=as_of_d,
        month=month_s,
        available_months=repo.get_available_months(),
        headline_sentence=headline,
        past_built_against_plan=res.past_built_against_plan,
        past_planned_units=res.past_planned_units,
        carryover_catchup_built=res.carryover_catchup_built,
        future_planned_units=res.future_planned_units,
        future_expected_units=res.future_expected_units,
        metrics=m,
        plan_integrity=PlanIntegritySummary(**pi.__dict__),
        confidence=_confidence_badge(res),
        days=days_out,
        orders=orders_out,
        products=prods_out,
        top_actions=[_to_action_out(a) for a in actions[:10]],
    ).model_dump()


@router.get("/dashboard", response_model=DashboardResponse)
async def get_dashboard(
    request: Request,
    as_of: str | None = Query(default=None),
    month: str | None = Query(default=None),
) -> Any:
    as_of_d = _parse_as_of(as_of)
    month_s = _default_month(as_of_d, month)
    return await _async_cached_json(
        request, ("dashboard", as_of_d.isoformat(), month_s), lambda db: _build_dashboard(db, as_of_d, month_s)
    )


@router.get("/readiness")
async def get_readiness(
    request: Request,
    as_of: str | None = Query(default=None),
    month: str | None = Query(default=None),
) -> Any:
    as_of_d = _parse_as_of(as_of)
    month_s = _default_month(as_of_d, month)

    def _build(db: Session) -> dict[str, Any]:
        res, _, _ = _get_eval(db, as_of_d, month_s, with_chase=False)
        return {
            "as_of": as_of_d.isoformat(),
            "month": month_s,
            "metrics": _to_metrics(res.totals).model_dump(),
            "plan_integrity": res.plan_integrity.__dict__,
            "confidence": _confidence_badge(res).model_dump(),
            "lines": [_to_line_out(l, include_parts=False).model_dump() for l in res.line_results],
        }

    return await _async_cached_json(request, ("readiness", as_of_d.isoformat(), month_s), _build)


def _build_readiness_days(db: Session, as_of_d: date, month_s: str, day: str | None) -> dict[str, Any]:
    res, _, _ = _get_eval(db, as_of_d, month_s, with_chase=False)
    days_out = []
    for d, is_p, ag, ls, blk, why in res.day_groups:
        if day and d.isoformat() != day:
            continue
        days_out.append(
            {
                "build_date": d.isoformat(),
                "is_past": is_p,
                "metrics": _to_metrics(ag).model_dump(),
                "primary_blocker": blk,
                "why_sentence": why,
                "lines": [_to_line_out(l, include_parts=bool(day)).model_dump() for l in ls],
            }
        )
    return {"as_of": as_of_d.isoformat(), "month": month_s, "days": days_out}


@router.get("/readiness/days")
async def get_readiness_days(
    request: Request,
    as_of: str | None = Query(default=None),
    month: str | None = Query(default=None),
    day: str | None = Query(default=None),
) -> Any:
    as_of_d = _parse_as_of(as_of)
    month_s = _default_month(as_of_d, month)
    return await _async_cached_json(
        request,
        ("readiness_days", as_of_d.isoformat(), month_s, day or "*"),
        lambda db: _build_readiness_days(db, as_of_d, month_s, day),
    )


def _build_orders(db: Session, as_of_d: date, month_s: str, limit: int | None, offset: int) -> dict[str, Any]:
    res, _, _ = _get_eval(db, as_of_d, month_s, with_chase=False)
    orders_all = [
        OrderSummaryOut(
            so_id=so_id,
            customer_id=ls[0].customer_id,
            customer_name=ls[0].customer_name,
            customer_segment=ls[0].customer_segment,
            due_date=ls[0].due_date,
            so_status=ls[0].so_status,
            metrics=_to_metrics(ag),
            line_count=len(ls),
            products=sorted({x.fg_code for x in ls}),
            primary_blocker=blk,
            why_sentence=why,
            safe_to_promise_date=res.safe_to_promise_by_order.get(so_id, (None, ""))[0],
            safe_to_promise_note=res.safe_to_promise_by_order.get(so_id, (None, ""))[1],
        ).model_dump()
        for so_id, ag, ls, blk, why in res.order_groups
    ]
    sliced = orders_all[offset : offset + limit] if limit is not None else orders_all[offset:]
    return {
        "as_of": as_of_d.isoformat(),
        "month": month_s,
        "total": len(orders_all),
        "orders": sliced,
    }


@router.get("/orders")
async def get_orders(
    request: Request,
    as_of: str | None = Query(default=None),
    month: str | None = Query(default=None),
    limit: int | None = Query(default=None, ge=1, le=500),
    offset: int = Query(default=0, ge=0),
) -> Any:
    as_of_d = _parse_as_of(as_of)
    month_s = _default_month(as_of_d, month)
    return await _async_cached_json(
        request,
        ("orders", as_of_d.isoformat(), month_s, limit or "*", offset),
        lambda db: _build_orders(db, as_of_d, month_s, limit, offset),
    )


@router.get("/orders/{so_id}")
async def get_order_detail(
    so_id: str,
    request: Request,
    as_of: str | None = Query(default=None),
    month: str | None = Query(default=None),
) -> Any:
    as_of_d = _parse_as_of(as_of)
    month_s = _default_month(as_of_d, month)

    def _build(db: Session) -> dict[str, Any]:
        res, actions, _ = _get_eval(db, as_of_d, month_s, with_chase=True)
        match = next(((oid, ag, ls, blk, why) for oid, ag, ls, blk, why in res.order_groups if oid == so_id), None)
        if match is None:
            raise HTTPException(status_code=404, detail=f"Sales order {so_id} not found in {month_s} plan")
        oid, ag, ls, blk, why = match
        rel_actions = [_to_action_out(a).model_dump() for a in actions if so_id in a.affected_orders]
        stp_d, stp_note = res.safe_to_promise_by_order.get(so_id, (None, ""))
        return {
            "as_of": as_of_d.isoformat(),
            "month": month_s,
            "so_id": oid,
            "customer_name": ls[0].customer_name,
            "customer_segment": ls[0].customer_segment,
            "due_date": ls[0].due_date.isoformat(),
            "so_status": ls[0].so_status,
            "metrics": _to_metrics(ag).model_dump(),
            "primary_blocker": blk,
            "why_sentence": why,
            "safe_to_promise_date": stp_d.isoformat() if stp_d else None,
            "safe_to_promise_note": stp_note,
            "lines": [_to_line_out(l, include_parts=True).model_dump() for l in ls],
            "actions": rel_actions,
        }

    return await _async_cached_json(request, ("order_detail", as_of_d.isoformat(), month_s, so_id), _build)


@router.get("/products/{fg_code}")
async def get_product_detail(
    fg_code: str,
    request: Request,
    as_of: str | None = Query(default=None),
    month: str | None = Query(default=None),
) -> Any:
    as_of_d = _parse_as_of(as_of)
    month_s = _default_month(as_of_d, month)

    def _build(db: Session) -> dict[str, Any]:
        res, _, data = _get_eval(db, as_of_d, month_s, with_chase=False)
        match = next(((code, ag, ls, blk, why) for code, ag, ls, blk, why in res.product_groups if code == fg_code), None)
        if match is None:
            raise HTTPException(status_code=404, detail=f"Product {fg_code} not found in {month_s} plan")
        _code, ag, ls, blk, why = match
        bom_items = [
            {
                "rm_code": b.rm_code,
                "rm_name": data.products[b.rm_code][0] if b.rm_code in data.products else b.rm_code,
                "qty_per_fg": b.qty_per_fg,
                "bom_status": b.bom_status,
            }
            for b in data.bom_by_fg.get(fg_code, [])
        ]
        return {
            "as_of": as_of_d.isoformat(),
            "month": month_s,
            "fg_code": fg_code,
            "fg_name": ls[0].fg_name,
            "category": ls[0].fg_category,
            "bom_approved": ls[0].bom_approved,
            "metrics": _to_metrics(ag).model_dump(),
            "primary_blocker": blk,
            "why_sentence": why,
            "bom": bom_items,
            "lines": [_to_line_out(l, include_parts=True).model_dump() for l in ls],
        }

    return await _async_cached_json(request, ("product_detail", as_of_d.isoformat(), month_s, fg_code), _build)


@router.get("/materials/{rm_code}")
async def get_material_detail(
    rm_code: str,
    request: Request,
    as_of: str | None = Query(default=None),
    month: str | None = Query(default=None),
) -> Any:
    as_of_d = _parse_as_of(as_of)
    month_s = _default_month(as_of_d, month)

    def _build(db: Session) -> dict[str, Any]:
        res, _, data = _get_eval(db, as_of_d, month_s, with_chase=False)
        if rm_code not in data.products:
            raise HTTPException(status_code=404, detail=f"Material {rm_code} not found")
        pinfo = data.products[rm_code]

        reserved_entries = [
            {"so_id": so, "qty_usable": q}
            for (rc, so), q in sorted(data.reserved_stock.items())
            if rc == rm_code and q > 0
        ]
        free_qty = data.free_stock.get(rm_code, 0.0) if data.has_snapshot else None

        recs_by_pol: dict[str, list[Any]] = defaultdict(list)
        for r in data.receipts:
            recs_by_pol[r.po_line_id].append(r)

        po_lines = []
        for pol in data.purchase_order_lines:
            if pol.rm_code != rm_code:
                continue
            po = data.purchase_orders.get(pol.po_id)
            if not po:
                continue
            v = data.vendors.get(po.vendor_id)
            recs = recs_by_pol.get(pol.po_line_id, [])
            passed = sum(data.quality_checks[r.receipt_id].qty_passed for r in recs if r.receipt_id in data.quality_checks)
            waiting = sum(r.qty for r in recs if r.receipt_id not in data.quality_checks)
            po_lines.append(
                {
                    "po_id": po.po_id,
                    "po_line_id": pol.po_line_id,
                    "so_id": po.so_id,
                    "vendor_id": po.vendor_id,
                    "vendor_name": v.name if v else po.vendor_id,
                    "buyer": data.people[po.buyer_id][0] if po.buyer_id in data.people else po.buyer_id,
                    "created_at": po.created_at.isoformat(),
                    "approved_at": po.approved_at.isoformat() if po.approved_at else None,
                    "promised_date": pol.promised_date.isoformat(),
                    "ordered_qty": pol.qty,
                    "passed_qty": passed,
                    "waiting_iqc_qty": waiting,
                    "outstanding_qty": max(0.0, pol.qty - passed - waiting),
                    "unit_price_inr": pol.unit_price,
                    "currency": po.currency,
                }
            )

        demand_lines = []
        for l in res.line_results:
            for part in l.parts:
                if part.rm_code == rm_code:
                    demand_lines.append(
                        {
                            "plan_line_id": l.plan_line_id,
                            "build_date": l.build_date.isoformat(),
                            "so_id": l.so_id,
                            "fg_code": l.fg_code,
                            "required_qty": part.required_qty,
                            "usable_now": part.usable_now,
                            "incoming_expected": part.incoming_expected,
                            "shortfall_after_po": part.shortfall_after_po,
                            "stage": part.stage,
                            "limiting_factor": part.limiting_factor,
                            "reason": part.reason,
                        }
                    )

        return {
            "as_of": as_of_d.isoformat(),
            "month": month_s,
            "rm_code": rm_code,
            "rm_name": pinfo[0],
            "category": pinfo[2],
            "uom": pinfo[3],
            "snapshot_date": data.snapshot_date.isoformat() if data.snapshot_date else None,
            "free_stock": free_qty,
            "reserved_stock": reserved_entries,
            "po_lines": po_lines,
            "demand_lines": demand_lines,
        }

    return await _async_cached_json(request, ("material_detail", as_of_d.isoformat(), month_s, rm_code), _build)


@router.get("/purchase-orders/{po_id}")
async def get_po_detail(
    po_id: str,
    request: Request,
    as_of: str | None = Query(default=None),
    month: str | None = Query(default=None),
) -> Any:
    as_of_d = _parse_as_of(as_of)
    month_s = _default_month(as_of_d, month)

    def _build(db: Session) -> dict[str, Any]:
        res, _, data = _get_eval(db, as_of_d, month_s, with_chase=False)
        po = data.purchase_orders.get(po_id)
        if not po:
            raise HTTPException(status_code=404, detail=f"Purchase order {po_id} not found before {as_of_d}")

        v = data.vendors.get(po.vendor_id)
        vs = res.supplier_model.vendor_stats.get(po.vendor_id)
        buyer = data.people.get(po.buyer_id)
        lines = [pl for pl in data.purchase_order_lines if pl.po_id == po_id]
        recs_by_pol: dict[str, list[Any]] = defaultdict(list)
        for r in data.receipts:
            recs_by_pol[r.po_line_id].append(r)

        line_details = []
        for pl in lines:
            recs = recs_by_pol.get(pl.po_line_id, [])
            rec_out = []
            passed = 0.0
            waiting = 0.0
            for r in recs:
                qc = data.quality_checks.get(r.receipt_id)
                if qc:
                    passed += qc.qty_passed
                else:
                    waiting += r.qty
                rec_out.append(
                    {
                        "receipt_id": r.receipt_id,
                        "gate_date": r.gate_date.isoformat() if r.gate_date else None,
                        "grn_date": r.grn_date.isoformat(),
                        "qty": r.qty,
                        "qc_status": "Passed/Checked" if qc else "Waiting for quality check",
                        "qty_passed": qc.qty_passed if qc else None,
                        "qty_rejected": qc.qty_rejected if qc else None,
                        "checked_at": qc.checked_at.isoformat() if qc else None,
                    }
                )
            p_14d = res.supplier_model.p_po_line_usable_by(
                vendor_id=po.vendor_id,
                promised_date=pl.promised_date,
                build_date=as_of_d + timedelta(days=14),
                is_approved=po.approved_at is not None,
                is_partly_received=0.0 < sum(r.qty for r in recs) < pl.qty,
            )
            line_details.append(
                {
                    "po_line_id": pl.po_line_id,
                    "rm_code": pl.rm_code,
                    "rm_name": data.products[pl.rm_code][0] if pl.rm_code in data.products else pl.rm_code,
                    "qty": pl.qty,
                    "unit_price_inr": pl.unit_price,
                    "promised_date": pl.promised_date.isoformat(),
                    "days_past_promise": (as_of_d - pl.promised_date).days,
                    "passed_qty": passed,
                    "waiting_iqc_qty": waiting,
                    "outstanding_qty": max(0.0, pl.qty - passed),
                    "p_usable_within_14d": round(p_14d, 3),
                    "receipts": rec_out,
                }
            )

        sm = res.supplier_model
        distinct_lines = len(lines)
        distinct_parts = len({pl.rm_code for pl in lines})
        return {
            "as_of": as_of_d.isoformat(),
            "po_id": po.po_id,
            "so_id": po.so_id,
            "vendor": {
                "vendor_id": po.vendor_id,
                "name": v.name if v else po.vendor_id,
                "country": v.country if v else "",
                "lane": v.lane if v else "",
                "n_deliveries": vs.n_deliveries if vs else 0,
                "median_delay_days": vs.median_delay if vs else None,
                "p90_delay_days": vs.p90_delay if vs else None,
                "shrunk_pass_rate_pct": round(vs.shrunk_pass_rate * 100, 2) if vs else None,
            },
            "buyer": buyer[0] if buyer else po.buyer_id,
            "created_at": po.created_at.isoformat(),
            "approved_at": po.approved_at.isoformat() if po.approved_at else None,
            "status": po.status,
            "currency": po.currency,
            "same_truck_evidence": {
                "multi_line_pos_received": sm.multi_line_pos_received,
                "same_day_multi_line_pos": sm.same_day_multi_line_pos,
                "same_truck_share_pct": sm.same_truck_share_pct,
                "this_po_lines": distinct_lines,
                "this_po_parts": distinct_parts,
                "explanation": (
                    f"Before {as_of_d}, {sm.same_day_multi_line_pos} of {sm.multi_line_pos_received} multi-line POs "
                    f"({sm.same_truck_share_pct:.1f}%) had all lines booked at the warehouse on the same day. "
                    f"Our readiness simulation models all {distinct_parts} part(s) on {po.po_id} sharing one truck — "
                    f"if this truck is late, {distinct_parts} part(s) slip together."
                ),
            },
            "lines": line_details,
        }

    return await _async_cached_json(request, ("po_detail", as_of_d.isoformat(), month_s, po_id), _build)


def _build_suppliers(db: Session, as_of_d: date, month_s: str) -> dict[str, Any]:
    res, _, _ = _get_eval(db, as_of_d, month_s, with_chase=False)
    open_pos_by_v: dict[str, int] = defaultdict(int)
    for meta in res.po_state.values():
        open_pos_by_v[meta["vendor_id"]] += 1

    suppliers: list[dict[str, Any]] = []
    sm = res.supplier_model
    g_delays = sm.global_delays
    g_med = float(g_delays[len(g_delays) // 2]) if g_delays else 0.0
    for vid, vs in sorted(sm.vendor_stats.items()):
        lane_med = sm.lane_median_delay.get(vs.lane, g_med)
        lane_pr = sm.lane_pass_rate.get(vs.lane, sm.global_pass_rate)
        suppliers.append(
            {
                "vendor_id": vid,
                "name": vs.name,
                "country": vs.country,
                "lane": vs.lane,
                "n_deliveries": vs.n_deliveries,
                "low_data": vs.n_deliveries < 10,
                "mean_delay_days": round(vs.mean_delay, 1) if vs.mean_delay is not None else None,
                "median_delay_days": vs.median_delay,
                "p90_delay_days": vs.p90_delay,
                "on_time_rate_pct": round(vs.on_time_rate * 100, 1) if vs.on_time_rate is not None else None,
                "received_on_time_rate_pct": (
                    round(vs.received_on_time_rate * 100, 1) if vs.received_on_time_rate is not None else None
                ),
                "qty_checked": vs.qty_checked,
                "qty_passed": vs.qty_passed,
                "quality_pass_rate_pct": round(vs.raw_pass_rate * 100, 2) if vs.raw_pass_rate is not None else None,
                "shrunk_pass_rate_pct": round(vs.shrunk_pass_rate * 100, 2),
                "assumed_lane_delay_days": round(lane_med, 1),
                "assumed_lane_pass_rate_pct": round(lane_pr * 100, 2),
                "open_pos_count": open_pos_by_v.get(vid, 0),
            }
        )
    suppliers.sort(key=lambda x: (-(x["median_delay_days"] or -999), x["vendor_id"]))
    return {"as_of": as_of_d.isoformat(), "suppliers": suppliers}


def _month_mondays_up_to(month_s: str, as_of_d: date) -> list[date]:
    y, m = map(int, month_s.split("-"))
    d = date(y, m, 1)
    while d.weekday() != 0:  # Monday = 0
        d += timedelta(days=1)
    pts: list[date] = []
    while d <= as_of_d:
        pts.append(d)
        d += timedelta(days=7)
    return pts


def _build_readiness_trend(db: Session, as_of_d: date, month_s: str) -> dict[str, Any]:
    db_sig, persist = _db_scope(db)
    key = ("trend", db_sig, as_of_d.isoformat(), month_s, PARAMS_VERSION)

    def _compute() -> dict[str, Any]:
        repo = AsOfRepository(db)
        bundle = repo.get_snapshot_bundle(as_of=as_of_d, month=month_s)
        plan_lines = bundle.plan_lines
        is_plan_final = (
            all(getattr(pl, "plan_status", "final") == "final" for pl in plan_lines)
            if plan_lines
            else True
        )

        # Always compute final point directly from _get_eval so it matches Overview headline identically.
        head_res, _, _ = _get_eval(db, as_of_d, month_s, with_chase=False)
        points: list[dict[str, Any]] = []
        omitted_reason: str | None = None

        if is_plan_final:
            mondays = _month_mondays_up_to(month_s, as_of_d)
            for md in mondays:
                if md == as_of_d:
                    continue
                r, _, _ = _get_eval(db, md, month_s, with_chase=False)
                points.append(
                    {
                        "as_of": md.isoformat(),
                        "label": md.strftime("%d %b"),
                        "expected_pct": round(r.totals.expected_pct, 2),
                        "expected_units": round(r.totals.expected_units, 2),
                        "planned_units": round(r.totals.planned_units, 2),
                        "can_build_today_pct": (
                            round(r.totals.can_build_today_pct, 2)
                            if r.totals.can_build_today_pct is not None
                            else None
                        ),
                        "is_selected": False,
                    }
                )
            if not mondays:
                omitted_reason = (
                    f"No Monday of {month_s} occurred on or before {as_of_d}, so only the current point is shown."
                )
        else:
            omitted_reason = (
                f"The {month_s} plan is marked draft (not final), so earlier Monday trend points are omitted until the plan is finalised."
            )

        points.append(
            {
                "as_of": as_of_d.isoformat(),
                "label": as_of_d.strftime("%d %b"),
                "expected_pct": round(head_res.totals.expected_pct, 2),
                "expected_units": round(head_res.totals.expected_units, 2),
                "planned_units": round(head_res.totals.planned_units, 2),
                "can_build_today_pct": (
                    round(head_res.totals.can_build_today_pct, 2)
                    if head_res.totals.can_build_today_pct is not None
                    else None
                ),
                "is_selected": True,
            }
        )

        return {
            "as_of": as_of_d.isoformat(),
            "month": month_s,
            "is_plan_final": is_plan_final,
            "omitted_reason": omitted_reason,
            "headline_expected_pct": round(head_res.totals.expected_pct, 2),
            "points": points,
        }

    return readiness_cache.get_or_compute(key, _compute, persist_disk=persist)


@router.get("/readiness/trend")
async def get_readiness_trend(
    request: Request,
    as_of: str | None = Query(default=None),
    month: str | None = Query(default=None),
) -> Any:
    as_of_d = _parse_as_of(as_of)
    month_s = _default_month(as_of_d, month)
    return await _async_cached_json(
        request,
        ("trend", as_of_d.isoformat(), month_s),
        lambda db: _build_readiness_trend(db, as_of_d, month_s),
    )


@router.get("/suppliers")
async def get_suppliers(
    request: Request,
    as_of: str | None = Query(default=None),
    month: str | None = Query(default=None),
) -> Any:
    as_of_d = _parse_as_of(as_of)
    month_s = _default_month(as_of_d, month)
    return await _async_cached_json(
        request, ("suppliers", as_of_d.isoformat(), month_s), lambda db: _build_suppliers(db, as_of_d, month_s)
    )


def _build_shared_blockers(actions: list[ChaseAction]) -> dict[str, list[dict[str, Any]]]:
    """Top 5 parts and top 5 vendors holding back the most unique orders across chase actions."""
    parts_map: dict[str, dict[str, Any]] = {}
    vendors_map: dict[str, dict[str, Any]] = {}

    for a in actions:
        if a.rm_code:
            entry = parts_map.setdefault(
                a.rm_code,
                {
                    "key": a.rm_code,
                    "label": f"{a.rm_code} · {a.rm_name or a.rm_code}",
                    "orders": set(),
                    "units_unlocked": 0.0,
                    "value_unlocked_inr": 0.0,
                    "saw_value": False,
                    "actions_count": 0,
                    "top_action_id": a.action_id,
                    "top_action_rank": a.rank,
                    "top_action_title": a.title,
                },
            )
            entry["orders"].update(a.affected_orders)
            entry["units_unlocked"] += a.units_unlocked
            if a.value_unlocked_inr is not None:
                entry["saw_value"] = True
                entry["value_unlocked_inr"] += a.value_unlocked_inr
            entry["actions_count"] += 1

        if a.vendor_id:
            ventry = vendors_map.setdefault(
                a.vendor_id,
                {
                    "key": a.vendor_id,
                    "label": a.vendor_name or a.vendor_id,
                    "orders": set(),
                    "units_unlocked": 0.0,
                    "value_unlocked_inr": 0.0,
                    "saw_value": False,
                    "actions_count": 0,
                    "top_action_id": a.action_id,
                    "top_action_rank": a.rank,
                    "top_action_title": a.title,
                },
            )
            ventry["orders"].update(a.affected_orders)
            ventry["units_unlocked"] += a.units_unlocked
            if a.value_unlocked_inr is not None:
                ventry["saw_value"] = True
                ventry["value_unlocked_inr"] += a.value_unlocked_inr
            ventry["actions_count"] += 1

    def _finalize(src: dict[str, dict[str, Any]]) -> list[dict[str, Any]]:
        rows = [
            {
                "key": v["key"],
                "label": v["label"],
                "orders_count": len(v["orders"]),
                "orders": sorted(v["orders"]),
                "actions_count": v["actions_count"],
                "units_unlocked": round(v["units_unlocked"], 2),
                "value_unlocked_inr": round(v["value_unlocked_inr"], 2) if v["saw_value"] else None,
                "top_action_id": v["top_action_id"],
                "top_action_rank": v["top_action_rank"],
                "top_action_title": v["top_action_title"],
            }
            for v in src.values()
        ]
        rows.sort(
            key=lambda r: (
                -r["orders_count"],
                -(r["value_unlocked_inr"] or 0.0),
                -r["units_unlocked"],
                r["key"],
            )
        )
        return rows[:5]

    return {"parts": _finalize(parts_map), "vendors": _finalize(vendors_map)}


def _build_actions(
    db: Session, as_of_d: date, month_s: str, owner: str | None, action_type: str | None, limit: int | None, offset: int
) -> dict[str, Any]:
    _, actions, _ = _get_eval(db, as_of_d, month_s, with_chase=True)
    shared = _build_shared_blockers(actions)
    out = [_to_action_out(a).model_dump() for a in actions]
    if owner:
        out = [x for x in out if x["owner"] == owner]
    if action_type:
        out = [x for x in out if x["action_type"] == action_type]
    total = len(out)
    sliced = out[offset : offset + limit] if limit is not None else out[offset:]
    return {
        "as_of": as_of_d.isoformat(),
        "month": month_s,
        "total": total,
        "actions": sliced,
        "shared_blockers": shared,
    }


@router.get("/actions")
async def get_actions(
    request: Request,
    as_of: str | None = Query(default=None),
    month: str | None = Query(default=None),
    owner: str | None = Query(default=None),
    action_type: str | None = Query(default=None),
    limit: int | None = Query(default=None, ge=1, le=500),
    offset: int = Query(default=0, ge=0),
) -> Any:
    as_of_d = _parse_as_of(as_of)
    month_s = _default_month(as_of_d, month)
    return await _async_cached_json(
        request,
        ("actions", as_of_d.isoformat(), month_s, owner or "*", action_type or "*", limit or "*", offset),
        lambda db: _build_actions(db, as_of_d, month_s, owner, action_type, limit, offset),
    )


def _build_simulate(db: Session, req: SimulateRequest) -> dict[str, Any]:
    base_res, base_actions, data = _get_eval(db, req.as_of, req.month, with_chase=True)
    ov = SimulationOverrides(
        approve_bom_fgs=set(req.approve_bom_fgs),
        approve_po_ids=set(req.approve_po_ids),
        clear_iqc_po_ids=set(req.clear_iqc_po_ids),
        expedite_po_ids=set(req.expedite_po_ids),
        po_date_shifts=dict(req.po_date_shifts),
        mark_po_arrived=set(req.mark_po_arrived),
        reject_po_qty=dict(req.reject_po_qty),
        vendor_reliability_mult=dict(req.vendor_reliability_mult),
        add_free_stock=dict(req.add_free_stock),
    )
    is_noop = not any(
        [
            ov.approve_bom_fgs,
            ov.approve_po_ids,
            ov.clear_iqc_po_ids,
            ov.expedite_po_ids,
            ov.po_date_shifts,
            ov.mark_po_arrived,
            ov.reject_po_qty,
            ov.vendor_reliability_mult,
            ov.add_free_stock,
        ]
    )
    if is_noop:
        sim_res = base_res
        sim_actions = base_actions
    else:
        sim_res = evaluate_readiness(data, overrides=ov, run_monte_carlo=True, supplier_model=base_res.supplier_model)
        sim_actions = compute_chase_list(data, sim_res, base_overrides=ov)

    base_m = _to_metrics(base_res.totals)
    sim_m = _to_metrics(sim_res.totals)
    sim_ids = {a.action_id for a in sim_actions}
    resolved = [a.action_id for a in base_actions if a.action_id not in sim_ids]

    delta_risk = (
        round(sim_m.value_at_risk_inr - base_m.value_at_risk_inr, 2)
        if (sim_m.value_at_risk_inr is not None and base_m.value_at_risk_inr is not None)
        else None
    )

    planned = base_res.totals.planned_units
    delta_pct_pts = (
        round(((sim_res.totals.expected_units - base_res.totals.expected_units) / planned) * 100, 2)
        if planned > 0
        else 0.0
    )

    return SimulateResponse(
        as_of=req.as_of,
        month=req.month,
        baseline=base_m,
        simulated=sim_m,
        delta_units=round(sim_res.totals.expected_units - base_res.totals.expected_units, 2),
        delta_pct_points=delta_pct_pts,
        delta_value_at_risk_inr=delta_risk,
        baseline_actions=[_to_action_out(a) for a in base_actions[:15]],
        simulated_actions=[_to_action_out(a) for a in sim_actions[:15]],
        resolved_action_ids=resolved,
    ).model_dump()


@router.post("/simulate", response_model=SimulateResponse)
async def post_simulate(req: SimulateRequest, request: Request) -> Any:
    return await _async_cached_json(
        request,
        ("sim_json", req.model_dump_json()),
        lambda db: _build_simulate(db, req),
        use_etag=False,
    )


def _compute_backtest_cached(db: Session) -> dict[str, Any]:
    db_sig, persist = _db_scope(db)
    key = ("backtest", db_sig, PARAMS_VERSION)

    def _compute():
        repo = AsOfRepository(db)
        full_acts = [
            ActualItem(a.build_date, a.so_id, a.fg_code, a.built_qty)
            for a in repo.get_all_actuals()
        ]
        oct_d = bundle_to_engine_data(repo.get_snapshot_bundle(date(2026, 10, 5), "2026-10"), "2026-10")
        nov_d = bundle_to_engine_data(repo.get_snapshot_bundle(date(2026, 11, 1), "2026-11"), "2026-11")
        dec1_d = bundle_to_engine_data(repo.get_snapshot_bundle(date(2026, 12, 1), "2026-12"), "2026-12")

        cal_oct = fit_calibration_on_history([(oct_d, date(2026, 10, 31), full_acts)])
        nov_bt = run_backtest_eval(nov_d, date(2026, 11, 30), full_acts, cal_oct)

        cal_oct_nov = fit_calibration_on_history(
            [(oct_d, date(2026, 10, 31), full_acts), (nov_d, date(2026, 11, 30), full_acts)]
        )
        dec_bt = run_backtest_eval(dec1_d, date(2026, 12, 14), full_acts, cal_oct_nov)
        return {
            "november": nov_bt,
            "december_partial": dec_bt,
        }

    return readiness_cache.get_or_compute(key, _compute, persist_disk=persist)


def _build_backtest(db: Session, req_as_of: str) -> dict[str, Any]:
    bt = _compute_backtest_cached(db)
    return {
        "requested_as_of": req_as_of,
        **bt,
    }


@router.get("/backtest")
async def get_backtest(
    request: Request,
    as_of: str | None = Query(default=None),
) -> Any:
    req_as_of = as_of or settings.default_as_of
    return await _async_cached_json(
        request, ("backtest", req_as_of), lambda db: _build_backtest(db, req_as_of)
    )


def _get_inbox_reconciliation(db: Session) -> dict[str, Any]:
    db_sig, persist = _db_scope(db)
    key = ("inbox_reconcile", db_sig, "2026-12-15", PARAMS_VERSION)

    def _compute():
        repo = AsOfRepository(db)
        all_items = repo.get_inbox_items()
        dec_res, _, _ = _get_eval(db, date(2026, 12, 15), "2026-12", with_chase=False)
        jan_res, _, _ = _get_eval(db, date(2026, 12, 15), "2027-01", with_chase=False)
        return reconcile_inbox(all_items, dec_res, jan_res)

    return readiness_cache.get_or_compute(key, _compute, persist_disk=persist)


def _build_inbox(
    db: Session,
    as_of_d: date,
    severity: str | None,
    stage: str | None,
    owner: str | None,
    vendor: str | None,
    customer: str | None,
    q: str | None,
    limit: int | None,
    offset: int,
) -> dict[str, Any]:
    repo = AsOfRepository(db)
    all_items = repo.get_inbox_items()
    reconciliation = _get_inbox_reconciliation(db)

    filtered = all_items
    if severity:
        filtered = [x for x in filtered if x.severity == severity]
    if stage:
        norm_target = normalize_inbox_stage(stage)
        filtered = [x for x in filtered if normalize_inbox_stage(x.stage) == norm_target]
    if owner:
        filtered = [x for x in filtered if x.owner == owner]
    if vendor:
        filtered = [x for x in filtered if (x.vendor or "Not yet raised") == vendor]
    if customer:
        filtered = [x for x in filtered if x.customer == customer]
    if q:
        ql = q.lower()
        filtered = [
            x
            for x in filtered
            if ql in x.so_id.lower()
            or ql in x.customer.lower()
            or ql in x.fg_code.lower()
            or ql in x.fg_name.lower()
            or ql in x.rm_code.lower()
            or ql in x.rm_name.lower()
            or ql in (x.po_id or "").lower()
            or ql in (x.vendor or "").lower()
            or ql in x.owner.lower()
        ]

    stage_counts: dict[str, int] = defaultdict(int)
    owner_counts: dict[str, int] = defaultdict(int)
    severity_counts: dict[str, int] = defaultdict(int)
    owner_risk: dict[str, float] = defaultdict(float)
    customer_risk: dict[str, float] = defaultdict(float)
    seen_line_keys: set[tuple[str, str, date]] = set()
    seen_owner_line_keys: set[tuple[str, str, str, date]] = set()
    dec_unique_risk = 0.0
    raw_row_sum = 0.0

    for x in filtered:
        st_norm = normalize_inbox_stage(x.stage)
        stage_counts[st_norm] += 1
        owner_counts[x.owner] += 1
        severity_counts[x.severity] += 1
        if x.value_at_risk is not None:
            raw_row_sum += x.value_at_risk
            lkey = (x.so_id, x.fg_code, x.build_date)
            if lkey not in seen_line_keys:
                seen_line_keys.add(lkey)
                customer_risk[x.customer] += x.value_at_risk
                if x.build_date.year == 2026 and x.build_date.month == 12:
                    dec_unique_risk += x.value_at_risk
            okey = (x.owner, x.so_id, x.fg_code, x.build_date)
            if okey not in seen_owner_line_keys:
                seen_owner_line_keys.add(okey)
                owner_risk[x.owner] += x.value_at_risk

    total_filtered = len(filtered)
    page_items = filtered[offset : offset + limit] if limit is not None else filtered[offset:]

    rows_out = [
        {
            "id": x.id,
            "customer": x.customer,
            "so_id": x.so_id,
            "so_due_date": x.so_due_date.isoformat(),
            "so_value": x.so_value,
            "fg_code": x.fg_code,
            "fg_name": x.fg_name,
            "build_date": x.build_date.isoformat(),
            "planned_qty": x.planned_qty,
            "value_at_risk": x.value_at_risk,
            "rm_code": x.rm_code,
            "rm_name": x.rm_name,
            "qty_needed": x.qty_needed,
            "qty_usable": x.qty_usable,
            "stage": normalize_inbox_stage(x.stage),
            "owner": x.owner,
            "days_in_stage": x.days_in_stage,
            "root_cause": x.root_cause,
            "severity": x.severity,
            "vendor": x.vendor,
            "po_id": x.po_id,
            "recommended_action": _recommend_inbox_action(x),
        }
        for x in page_items
    ]

    return {
        "as_of": as_of_d.isoformat(),
        "export_date": "2026-12-15",
        "total_unfiltered": len(all_items),
        "total_filtered": total_filtered,
        "facets": {
            "stages": [
                st
                for st in INBOX_STAGE_ORDER
                if any(normalize_inbox_stage(x.stage) == st for x in all_items)
            ],
            "owners": sorted({x.owner for x in all_items}),
            "severities": ["Critical", "Warning", "Watch"],
            "customers": sorted({x.customer for x in all_items}),
            "vendors": sorted({x.vendor or "Not yet raised" for x in all_items}),
        },
        "counts_by_stage": order_stage_counts(dict(stage_counts)),
        "counts_by_owner": dict(owner_counts),
        "counts_by_severity": dict(severity_counts),
        "value_at_risk_by_owner": {k: round(v, 2) for k, v in owner_risk.items()},
        "value_at_risk_by_customer": {k: round(v, 2) for k, v in customer_risk.items()},
        "unique_value_at_risk_inr": round(sum(customer_risk.values()), 2),
        "december_unique_value_at_risk_inr": round(dec_unique_risk, 2),
        "raw_row_sum_inr": round(raw_row_sum, 2),
        "reconciliation": reconciliation,
        "items": rows_out,
    }


@router.get("/inbox")
async def get_inbox(
    request: Request,
    as_of: str | None = Query(default=None),
    severity: str | None = Query(default=None),
    stage: str | None = Query(default=None),
    owner: str | None = Query(default=None),
    vendor: str | None = Query(default=None),
    customer: str | None = Query(default=None),
    q: str | None = Query(default=None),
    limit: int | None = Query(default=None, ge=1, le=1000),
    offset: int = Query(default=0, ge=0),
) -> Any:
    as_of_d = _parse_as_of(as_of)
    return await _async_cached_json(
        request,
        ("inbox", as_of_d.isoformat(), severity or "*", stage or "*", owner or "*", vendor or "*", customer or "*", q or "*", limit or "*", offset),
        lambda db: _build_inbox(db, as_of_d, severity, stage, owner, vendor, customer, q, limit, offset),
    )


def _recommend_inbox_action(x: ValueChainInboxItem) -> str:
    if x.stage == "BOM not approved":
        return f"Escalate to {x.owner} to sign off BOM for {x.fg_code} immediately."
    if x.stage == "PO not raised":
        return f"Ask {x.owner} to raise PO for {x.qty_needed - x.qty_usable:.0f} units of {x.rm_code}."
    if x.stage == "PO awaiting approval":
        return f"Ask {x.owner} to approve {x.po_id or 'pending PO'} ({x.days_in_stage}d stuck)."
    if x.stage == "In quality check":
        return f"Prioritize quality check clearance with {x.owner} for {x.po_id or x.rm_code}."
    if x.stage in ("PO raised (with supplier)", "Partly received"):
        return f"Call {x.vendor or 'supplier'} on {x.po_id or 'PO'} to confirm dispatch date."
    return f"Review rejection/shortage on {x.po_id or x.rm_code} with {x.owner} and raise replacement PO."


def _build_data_quality(db: Session, as_of_d: date, month_s: str) -> dict[str, Any]:
    repo = AsOfRepository(db)
    res, _, _ = _get_eval(db, as_of_d, month_s, with_chase=False)
    issues = repo.get_data_quality_issues()
    r_cnt = int(db.execute(text("SELECT COUNT(*) FROM receipts")).scalar_one() or 0)
    qc_cnt = int(db.execute(text("SELECT COUNT(*) FROM quality_checks")).scalar_one() or 0)
    r_diff = 2205 - r_cnt
    qc_diff = 2181 - qc_cnt
    diff_txt = f"{r_diff} fewer each" if r_diff == qc_diff else f"{r_diff} fewer deliveries, {qc_diff} fewer quality checks"
    return {
        "as_of": as_of_d.isoformat(),
        "month": month_s,
        "freshness": {
            "latest_snapshot_date": res.snapshot_date.isoformat() if res.snapshot_date else None,
            "snapshot_age_days": (as_of_d - res.snapshot_date).days if res.snapshot_date else None,
            "inbox_export_date": "2026-12-15",
            "actuals_end_date": "2026-12-14",
        },
        "row_counts": {
            "pack_receipts": 2205,
            "pack_quality_checks": 2181,
            "receipts": r_cnt,
            "quality_checks": qc_cnt,
            "receipts_diff": r_diff,
            "quality_checks_diff": qc_diff,
            "note": (
                f"Row counts: the pack's text says 2,205 deliveries and 2,181 quality checks; "
                f"the CSV files contain {r_cnt:,} and {qc_cnt:,} ({diff_txt}). The app uses the files."
            ),
        },
        "confidence": _confidence_badge(res).model_dump(),
        "issues": [
            {
                "code": i.code,
                "category": i.category,
                "severity": i.severity,
                "table_name": i.table_name,
                "title": i.title,
                "affected_count": i.affected_count,
                "total_count": i.total_count,
                "examples": json.loads(i.examples_json),
                "handling_policy": i.handling_policy,
                "score_impact": i.score_impact,
            }
            for i in issues
        ],
    }


@router.get("/data-quality")
async def get_data_quality(
    request: Request,
    as_of: str | None = Query(default=None),
    month: str | None = Query(default=None),
) -> Any:
    as_of_d = _parse_as_of(as_of)
    month_s = _default_month(as_of_d, month)
    return await _async_cached_json(
        request, ("dq", as_of_d.isoformat(), month_s), lambda db: _build_data_quality(db, as_of_d, month_s)
    )


def _build_diff(db: Session, from_d: date, to_d: date, month_s: str) -> dict[str, Any]:
    res_from, act_from, data_from = _get_eval(db, from_d, month_s, with_chase=True)
    res_to, act_to, data_to = _get_eval(db, to_d, month_s, with_chase=True)

    m_from = _to_metrics(res_from.totals)
    m_to = _to_metrics(res_to.totals)
    risk_delta = (
        round(m_to.value_at_risk_inr - m_from.value_at_risk_inr, 2)
        if (m_to.value_at_risk_inr is not None and m_from.value_at_risk_inr is not None)
        else None
    )

    from_map = {a.action_id: a for a in act_from}
    to_map = {a.action_id: a for a in act_to}
    cleared = [
        {"action_id": aid, "title": a.title, "units_unlocked": a.units_unlocked, "owner": a.owner}
        for aid, a in from_map.items()
        if aid not in to_map
    ]
    appeared = [
        {"action_id": aid, "title": a.title, "units_unlocked": a.units_unlocked, "owner": a.owner}
        for aid, a in to_map.items()
        if aid not in from_map
    ]

    # Compare open POs between from_d and to_d using strictly each snapshot's state
    pos_arrived_or_cleared = []
    pos_slipped = []
    for po_id, meta_f in sorted(res_from.po_state.items()):
        v_name = data_from.vendors[meta_f["vendor_id"]].name if meta_f["vendor_id"] in data_from.vendors else meta_f["vendor_id"]
        if po_id not in res_to.po_state:
            pos_arrived_or_cleared.append(
                {
                    "po_id": po_id,
                    "vendor_name": v_name,
                    "promised_date": meta_f["promised_date"].isoformat(),
                    "status": "Arrived & quality cleared",
                }
            )
        else:
            meta_t = res_to.po_state[po_id]
            if not meta_f["is_approved"] and meta_t["is_approved"]:
                pos_arrived_or_cleared.append(
                    {
                        "po_id": po_id,
                        "vendor_name": v_name,
                        "promised_date": meta_t["promised_date"].isoformat(),
                        "status": "PO approved since prior date",
                    }
                )
            elif from_d <= meta_t["promised_date"] < to_d and not meta_t["is_partly_received"]:
                pos_slipped.append(
                    {
                        "po_id": po_id,
                        "vendor_name": v_name,
                        "promised_date": meta_t["promised_date"].isoformat(),
                        "days_overdue": (to_d - meta_t["promised_date"]).days,
                    }
                )

    top_actions_diff = []
    for a in act_to[:5]:
        prev_rank = from_map[a.action_id].rank if a.action_id in from_map else None
        top_actions_diff.append(
            {
                "action_id": a.action_id,
                "rank": a.rank,
                "prev_rank": prev_rank,
                "title": a.title,
                "owner": a.owner,
                "units_unlocked": a.units_unlocked,
                "is_new": prev_rank is None,
            }
        )

    return {
        "from_as_of": from_d.isoformat(),
        "to_as_of": to_d.isoformat(),
        "month": month_s,
        "from_metrics": m_from.model_dump(),
        "to_metrics": m_to.model_dump(),
        "score_delta_pts": round(m_to.expected_pct - m_from.expected_pct, 2),
        "units_delta": round(m_to.expected_units - m_from.expected_units, 2),
        "value_at_risk_delta_inr": risk_delta,
        "pos_arrived_or_cleared": pos_arrived_or_cleared[:15],
        "pos_slipped": sorted(pos_slipped, key=lambda x: -x["days_overdue"])[:15],
        "blockers_cleared": cleared[:15],
        "blockers_appeared": appeared[:15],
        "new_top_actions": top_actions_diff,
    }


@router.get("/diff")
async def get_as_of_diff(
    request: Request,
    from_as_of: str | None = Query(default=None),
    to_as_of: str | None = Query(default=None),
    month: str | None = Query(default=None),
) -> Any:
    to_d = _parse_as_of(to_as_of)
    from_d = _parse_as_of(from_as_of) if from_as_of else (to_d - timedelta(days=1))
    month_s = _default_month(to_d, month)
    return await _async_cached_json(
        request,
        ("diff", from_d.isoformat(), to_d.isoformat(), month_s),
        lambda db: _build_diff(db, from_d, to_d, month_s),
    )


def _build_allocation_compare(db: Session, as_of_d: date, month_s: str) -> dict[str, Any]:
    res_due, _, data = _get_eval(db, as_of_d, month_s, with_chase=False)
    res_val = evaluate_readiness(
        data=data,
        run_monte_carlo=False,
        supplier_model=res_due.supplier_model,
        allocation_policy="highest_value_first",
    )

    due_by_ord = {so_id: (ag, ls) for so_id, ag, ls, _, _ in res_due.order_groups}
    val_by_ord = {so_id: (ag, ls) for so_id, ag, ls, _, _ in res_val.order_groups}

    order_diffs: list[dict[str, Any]] = []
    gained = 0
    lost = 0
    for so_id, (ag_d, ls_d) in due_by_ord.items():
        ag_v, _ = val_by_ord[so_id]
        du = round(ag_v.expected_units - ag_d.expected_units, 2)
        if abs(du) >= 1.0:
            if du > 0:
                gained += 1
            else:
                lost += 1
            order_diffs.append(
                {
                    "so_id": so_id,
                    "customer_name": ls_d[0].customer_name,
                    "due_date": ls_d[0].due_date.isoformat(),
                    "due_first_units": ag_d.expected_units,
                    "value_first_units": ag_v.expected_units,
                    "delta_units": du,
                    "value_delta_inr": (
                        round((ag_d.value_at_risk_inr or 0.0) - (ag_v.value_at_risk_inr or 0.0), 2)
                        if (ag_d.value_at_risk_inr is not None and ag_v.value_at_risk_inr is not None)
                        else None
                    ),
                }
            )
    order_diffs.sort(key=lambda x: -abs(x["delta_units"]))

    m_due = _to_metrics(res_due.totals)
    m_val = _to_metrics(res_val.totals)
    risk_saved = (
        round((m_due.value_at_risk_inr or 0.0) - (m_val.value_at_risk_inr or 0.0), 2)
        if (m_due.value_at_risk_inr is not None and m_val.value_at_risk_inr is not None)
        else None
    )
    why = (
        "Free warehouse stock is shared across products. 'Earliest due date first' protects on-time OTIF for urgent customer orders; "
        "'Highest value first' redirects contested stock to higher-INR models, changing revenue at risk vs SLA due dates."
    )
    return {
        "as_of": as_of_d.isoformat(),
        "month": month_s,
        "earliest_due_date": m_due.model_dump(),
        "highest_value_first": m_val.model_dump(),
        "delta_units": round(m_val.expected_units - m_due.expected_units, 2),
        "delta_pct_pts": round(m_val.expected_pct - m_due.expected_pct, 2),
        "risk_reduced_inr": risk_saved,
        "orders_gained": gained,
        "orders_lost": lost,
        "order_diffs": order_diffs[:12],
        "why_policy_matters": why,
    }


@router.get("/allocation-compare")
async def get_allocation_compare(
    request: Request,
    as_of: str | None = Query(default=None),
    month: str | None = Query(default=None),
) -> Any:
    as_of_d = _parse_as_of(as_of)
    month_s = _default_month(as_of_d, month)
    return await _async_cached_json(
        request,
        ("alloc_compare", as_of_d.isoformat(), month_s),
        lambda db: _build_allocation_compare(db, as_of_d, month_s),
    )


def _build_start_now(db: Session, as_of_d: date, month_s: str) -> dict[str, Any]:
    """Parts in plan month needing PO placement or approval now, using exact Chase actions & pre-as_of vendor lead times."""
    res, actions, data = _get_eval(db, as_of_d, month_s, with_chase=True)
    sm = res.supplier_model

    # Latest known vendor per RM strictly from POs created before as_of
    rm_latest_vendor: dict[str, tuple[date, str]] = {}
    for pol in data.purchase_order_lines:
        po = data.purchase_orders.get(pol.po_id)
        if not po:
            continue
        cdate = po.created_at.date()
        prev = rm_latest_vendor.get(pol.rm_code)
        if prev is None or cdate > prev[0]:
            rm_latest_vendor[pol.rm_code] = (cdate, po.vendor_id)

    items: list[dict[str, Any]] = []
    for act in actions:
        if act.action_type not in ("Raise PO", "Approve PO"):
            continue
        vid = act.vendor_id or (rm_latest_vendor[act.rm_code][1] if act.rm_code and act.rm_code in rm_latest_vendor else None)
        vs = sm.vendor_stats.get(vid) if vid else None
        route = vs.lane if vs else "Domestic"
        v_name = vs.name if vs else (act.vendor_name or "Unassigned vendor")
        has_enough = bool(vs is not None and vs.n_deliveries >= 5 and vs.p90_usable_lead_days is not None)
        assumed_lead = max(1, int(round(sm.lane_p90_lead_days.get(route, sm.global_p90_lead_days))))
        vendor_lead = (
            max(1, int(round(vs.p90_usable_lead_days)))
            if (has_enough and vs is not None and vs.p90_usable_lead_days is not None)
            else None
        )
        effective_lead = vendor_lead if vendor_lead is not None else assumed_lead
        order_by_d = act.earliest_build_date - timedelta(days=effective_lead)
        days_overdue = max(0, (as_of_d - order_by_d).days)
        items.append(
            {
                "action_id": act.action_id,
                "action_type": act.action_type,
                "blocker_label": "No open PO (Raise PO)" if act.action_type == "Raise PO" else f"Draft PO awaiting approval ({act.po_id})",
                "rm_code": act.rm_code,
                "rm_name": act.rm_name,
                "po_id": act.po_id,
                "vendor_id": vid,
                "vendor_name": v_name,
                "route": route,
                "owner": act.owner,
                "owner_role": act.owner_role,
                "earliest_build_date": act.earliest_build_date.isoformat(),
                "has_enough_history": has_enough,
                "n_deliveries": vs.n_deliveries if vs else 0,
                "vendor_lead_days": vendor_lead,
                "assumed_lead_days": assumed_lead,
                "effective_lead_days": effective_lead,
                "lead_time_display": (
                    f"{vendor_lead}d (9 in 10 max from {vs.n_deliveries} deliveries)"
                    if (has_enough and vs is not None and vendor_lead is not None)
                    else f"Not enough history · Assumed {route} route avg ({assumed_lead}d)"
                ),
                "order_by_date": order_by_d.isoformat(),
                "is_overdue": order_by_d < as_of_d,
                "days_overdue": days_overdue,
                "units_unlocked": act.units_unlocked,
                "value_unlocked_inr": act.value_unlocked_inr,
                "affected_orders": act.affected_orders,
                "title": act.title,
            }
        )

    items.sort(
        key=lambda x: (
            -(x["value_unlocked_inr"] if x["value_unlocked_inr"] is not None else -1.0),
            -x["units_unlocked"],
            -x["days_overdue"],
            x["order_by_date"],
        )
    )
    overdue_cnt = sum(1 for x in items if x["is_overdue"])
    overdue_val = round(sum((x["value_unlocked_inr"] or 0.0) for x in items if x["is_overdue"]), 2)
    return {
        "as_of": as_of_d.isoformat(),
        "month": month_s,
        "headline_metrics": _to_metrics(res.totals).model_dump(),
        "total_items": len(items),
        "overdue_count": overdue_cnt,
        "overdue_value_inr": overdue_val,
        "items": items,
    }


@router.get("/start-now")
async def get_start_now(
    request: Request,
    as_of: str | None = Query(default=None),
    month: str | None = Query(default=None),
) -> Any:
    as_of_d = _parse_as_of(as_of)
    month_s = _default_month(as_of_d, month)
    return await _async_cached_json(
        request,
        ("start_now", as_of_d.isoformat(), month_s),
        lambda db: _build_start_now(db, as_of_d, month_s),
    )
