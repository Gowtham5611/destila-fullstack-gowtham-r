import time
from datetime import date

import pytest
from app.api.routes import _EVAL_CACHE, warm_startup_caches
from app.db.models import Base
from app.db.session import get_db
from app.engine.chase import compute_chase_list
from app.engine.readiness import evaluate_readiness
from app.engine.types import SimulationOverrides, bundle_to_engine_data
from app.ingest.loader import ingest_all
from app.main import app
from app.repositories.as_of_repo import AsOfRepository
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool
from tests.fixtures import HAS_REAL_DATA, IS_CI, get_active_data_dir


@pytest.fixture(scope="module")
def perf_client():
    _EVAL_CACHE.clear()
    engine = create_engine(
        "sqlite:///:memory:",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    Base.metadata.create_all(bind=engine)
    TestingSession = sessionmaker(bind=engine)
    db = TestingSession()
    ingest_all(db, get_active_data_dir(), force=True)
    warm_startup_caches(db)
    db.close()

    def override_get_db():
        s = TestingSession()
        try:
            yield s
        finally:
            s.close()

    app.dependency_overrides[get_db] = override_get_db
    with TestClient(app) as c:
        yield c
    app.dependency_overrides.clear()


def test_cached_endpoints_under_300ms_p95(perf_client):
    so_id = "SO-151" if HAS_REAL_DATA else "SO-F1"
    # Shared GitHub Actions runners have higher CPU jitter than dedicated local hardware;
    # enforce strict <300ms locally and a generous 1000ms ceiling on CI runners.
    cached_budget_ms = 1000.0 if IS_CI else 300.0
    endpoints = [
        "/api/health",
        "/api/dashboard?as_of=2026-12-15&month=2026-12",
        "/api/dashboard?as_of=2026-11-01&month=2026-11",
        "/api/readiness/days?as_of=2026-12-15&month=2026-12&day=2026-12-15",
        f"/api/orders/{so_id}?as_of=2026-12-15&month=2026-12",
        "/api/suppliers?as_of=2026-11-01&month=2026-11",
        "/api/actions?as_of=2026-12-15&month=2026-12",
        "/api/inbox?as_of=2026-12-15",
        "/api/data-quality?as_of=2026-11-01&month=2026-11",
        "/api/backtest?as_of=2026-12-15",
    ]
    for path in endpoints:
        samples = []
        for _ in range(5):
            t0 = time.perf_counter()
            r = perf_client.get(path)
            assert r.status_code == 200
            samples.append((time.perf_counter() - t0) * 1000)
        p95 = max(samples)
        assert p95 < cached_budget_ms, f"{path} cached p95={p95:.1f}ms exceeded {cached_budget_ms}ms budget"


def test_cold_compute_and_simulate_under_2s(perf_client):
    po_id = "PO-4785" if HAS_REAL_DATA else "PO-F-DRAFT"
    # Allow extra headroom for cold execution on shared CI VMs while keeping 2s local SLA.
    cold_budget_ms = 5000.0 if IS_CI else 2000.0
    _EVAL_CACHE.clear()
    t0 = time.perf_counter()
    r = perf_client.get("/api/dashboard?as_of=2026-12-15&month=2026-12")
    cold_ms = (time.perf_counter() - t0) * 1000
    assert r.status_code == 200
    assert cold_ms < cold_budget_ms, f"Cold dashboard compute {cold_ms:.1f}ms exceeded {cold_budget_ms}ms budget"

    t1 = time.perf_counter()
    sim = perf_client.post(
        "/api/simulate",
        json={"as_of": "2026-12-15", "month": "2026-12", "approve_po_ids": [po_id], "mark_po_arrived": [po_id]},
    )
    sim_ms = (time.perf_counter() - t1) * 1000
    assert sim.status_code == 200
    assert sim_ms < cold_budget_ms, f"Cold simulate {sim_ms:.1f}ms exceeded {cold_budget_ms}ms budget"


def test_counterfactual_incremental_equals_full_rerun():
    engine = create_engine("sqlite:///:memory:", connect_args={"check_same_thread": False})
    Base.metadata.create_all(bind=engine)
    db = sessionmaker(bind=engine)()
    try:
        ingest_all(db, get_active_data_dir(), force=True)
        repo = AsOfRepository(db)
        data = bundle_to_engine_data(repo.get_snapshot_bundle(date(2026, 12, 15), "2026-12"), "2026-12")
        base = evaluate_readiness(data, run_monte_carlo=False)
        actions = compute_chase_list(data, base)
        assert len(actions) > 0
        for act in actions:
            ov = SimulationOverrides()
            if act.action_type == "Approve BOM":
                ov.approve_bom_fgs.add(act.target_key)
            elif act.action_type == "Approve PO":
                ov.approve_po_ids.add(act.target_key)
                ov.expedite_po_ids.add(act.target_key)
            elif act.action_type == "Clear IQC":
                ov.clear_iqc_po_ids.add(act.target_key)
            elif act.action_type == "Chase Vendor":
                ov.expedite_po_ids.add(act.target_key)
            elif act.action_type == "Raise PO":
                for line in base.line_results:
                    if not line.is_past:
                        for p in line.parts:
                            if p.rm_code == act.target_key and p.shortfall_after_po > 1e-6:
                                ov.raise_po_keys.add((act.target_key, line.so_id))
            full = evaluate_readiness(data, overrides=ov, run_monte_carlo=False, supplier_model=base.supplier_model)
            full_du = round(full.totals.expected_units - base.totals.expected_units, 2)
            assert abs(full_du - act.units_unlocked) <= 0.05, f"{act.action_id}: inc={act.units_unlocked} vs full={full_du}"
    finally:
        db.close()


def test_top_10_actions_match_simulate_api(perf_client):
    """Top 10 chase actions match POST /api/simulate within 1 unit under the matching override."""
    r = perf_client.get("/api/actions?as_of=2026-12-15&month=2026-12&limit=10")
    assert r.status_code == 200
    actions = r.json()["actions"]
    assert len(actions) > 0
    for act in actions[:10]:
        payload: dict[str, object] = {"as_of": "2026-12-15", "month": "2026-12"}
        atype = act["action_type"]
        if atype in ("Approve PO", "Chase Vendor"):
            payload["expedite_po_ids"] = [act["target_key"]]
        elif atype == "Clear IQC":
            payload["clear_iqc_po_ids"] = [act["target_key"]]
        elif atype == "Approve BOM":
            payload["approve_bom_fgs"] = [act["target_key"]]
        else:
            continue
        sim = perf_client.post("/api/simulate", json=payload)
        assert sim.status_code == 200
        du = sim.json()["delta_units"]
        assert abs(du - act["units_unlocked"]) <= 1.0, (
            f"{act['action_id']}: action={act['units_unlocked']} vs simulate={du} (payload={payload})"
        )

    if HAS_REAL_DATA:
        # On PO-4785, expedited (matching What to Chase) unlocks +926; approval-only keeps delay risk (+100).
        s_exp = perf_client.post(
            "/api/simulate",
            json={"as_of": "2026-12-15", "month": "2026-12", "expedite_po_ids": ["PO-4785"]},
        )
        s_app = perf_client.post(
            "/api/simulate",
            json={"as_of": "2026-12-15", "month": "2026-12", "approve_po_ids": ["PO-4785"]},
        )
        assert s_exp.status_code == 200 and s_app.status_code == 200
        assert abs(s_exp.json()["delta_units"] - 926.0) <= 1.0
        assert abs(s_app.json()["delta_units"] - 100.0) <= 1.0
        # Rounding consistency: What to Chase and What-If compute points from unrounded values.
        po4785_action = next(a for a in actions if a["po_id"] == "PO-4785")
        assert s_exp.json()["delta_pct_points"] == po4785_action["readiness_points_unlocked"] == 3.67


def test_delay_preset_never_increases_readiness_for_not_due_pos():
    """For POs not yet overdue (promised_date >= as_of), a +5d date shift never raises readiness."""
    engine = create_engine("sqlite:///:memory:", connect_args={"check_same_thread": False})
    Base.metadata.create_all(bind=engine)
    db = sessionmaker(bind=engine)()
    try:
        ingest_all(db, get_active_data_dir(), force=True)
        repo = AsOfRepository(db)
        windows = (
            [(date(2026, 11, 1), "2026-11"), (date(2026, 12, 1), "2026-12"), (date(2026, 12, 15), "2027-01")]
            if HAS_REAL_DATA
            else [(date(2026, 12, 15), "2026-12")]
        )
        checked = 0
        for as_of_d, month_s in windows:
            data = bundle_to_engine_data(repo.get_snapshot_bundle(as_of_d, month_s), month_s)
            base = evaluate_readiness(data, run_monte_carlo=False)
            pol_prom: dict[str, date] = {}
            for pol in data.purchase_order_lines:
                if pol.po_id not in pol_prom or pol.promised_date < pol_prom[pol.po_id]:
                    pol_prom[pol.po_id] = pol.promised_date
            for po_id, prom in pol_prom.items():
                if prom >= as_of_d:
                    checked += 1
                    delayed = evaluate_readiness(
                        data,
                        overrides=SimulationOverrides(po_date_shifts={po_id: 5}),
                        run_monte_carlo=False,
                        supplier_model=base.supplier_model,
                    )
                    assert delayed.totals.expected_units <= base.totals.expected_units + 1e-6, (
                        f"({as_of_d}, {month_s}) {po_id} prom={prom}: +5d increased "
                        f"expected_units {base.totals.expected_units} -> {delayed.totals.expected_units}"
                    )
        assert checked > 0, "Expected at least one not-yet-overdue PO to test"
    finally:
        db.close()
