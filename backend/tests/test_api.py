import pytest
from app.api.routes import _EVAL_CACHE
from app.db.models import Base
from app.db.session import get_db
from app.ingest.loader import ingest_all
from app.main import app
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool
from tests.fixtures import HAS_REAL_DATA, get_active_data_dir


@pytest.fixture(scope="module")
def client():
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


def test_health_and_dashboard_reconciliation(client):
    r = client.get("/api/health")
    assert r.status_code == 200
    assert r.json()["status"] == "ok"
    assert "2026-12" in r.json()["available_months"]

    d = client.get("/api/dashboard?as_of=2026-12-15&month=2026-12")
    assert d.status_code == 200
    dash = d.json()
    m = dash["metrics"]
    if HAS_REAL_DATA:
        assert m["planned_units"] == 25250.0
        assert m["has_unknown_price"] is True
        assert m["unknown_price_units"] == 800.0
    else:
        assert m["planned_units"] > 0
        assert m["has_unknown_price"] is True
        assert m["unknown_price_units"] > 0
    # Totals match across days, orders, products
    assert m["expected_units"] == pytest.approx(sum(x["metrics"]["expected_units"] for x in dash["days"]), abs=0.1)
    assert m["expected_units"] == pytest.approx(sum(x["metrics"]["expected_units"] for x in dash["orders"]), abs=0.1)
    assert m["expected_units"] == pytest.approx(sum(x["metrics"]["expected_units"] for x in dash["products"]), abs=0.1)


def test_drilldown_endpoints_and_direct_paths(client):
    # Test both /api/* and /* aliases
    r1 = client.get("/readiness?as_of=2026-12-15&month=2026-12")
    r2 = client.get("/api/readiness?as_of=2026-12-15&month=2026-12")
    assert r1.status_code == 200 and r2.status_code == 200
    assert r1.json()["metrics"] == r2.json()["metrics"]

    days = client.get("/api/readiness/days?as_of=2026-12-15&month=2026-12").json()
    assert len(days["days"]) > 0

    orders = client.get("/api/orders?as_of=2026-12-15&month=2026-12").json()
    first_so = orders["orders"][0]["so_id"]
    od = client.get(f"/api/orders/{first_so}?as_of=2026-12-15&month=2026-12")
    assert od.status_code == 200

    pd = client.get(f"/api/products/{'CH-60-BB' if HAS_REAL_DATA else 'FG-OK'}?as_of=2026-12-15&month=2026-12")
    assert pd.status_code == 200

    mat = client.get(f"/api/materials/{'RM-IGN-0001' if HAS_REAL_DATA else 'RM-PO'}?as_of=2026-12-15&month=2026-12")
    assert mat.status_code == 200

    po = client.get(f"/api/purchase-orders/{'PO-5427' if HAS_REAL_DATA else 'PO-F-OPEN'}?as_of=2026-12-15&month=2026-12")
    assert po.status_code == 200

    sup = client.get("/api/suppliers?as_of=2026-12-15")
    assert sup.status_code == 200
    assert len(sup.json()["suppliers"]) == (32 if HAS_REAL_DATA else 3)


def test_simulate_noop_and_action_boost(client):
    noop = client.post("/api/simulate", json={"as_of": "2026-12-15", "month": "2026-12"})
    assert noop.status_code == 200
    nj = noop.json()
    assert nj["delta_units"] == 0.0
    assert nj["baseline"] == nj["simulated"]

    acts = client.get("/api/actions?as_of=2026-12-15&month=2026-12").json()
    assert len(acts["actions"]) > 0
    top = acts["actions"][0]
    payload = {"as_of": "2026-12-15", "month": "2026-12"}
    if top["action_type"] == "Approve PO" and top["po_id"]:
        payload["approve_po_ids"] = [top["po_id"]]
        payload["expedite_po_ids"] = [top["po_id"]]
    elif top["action_type"] == "Approve BOM":
        payload["approve_bom_fgs"] = [top["target_key"]]
    elif top["action_type"] == "Clear IQC" and top["po_id"]:
        payload["clear_iqc_po_ids"] = [top["po_id"]]
    elif top["action_type"] == "Chase Vendor" and top["po_id"]:
        payload["expedite_po_ids"] = [top["po_id"]]
    sim = client.post("/api/simulate", json=payload)
    assert sim.status_code == 200
    assert sim.json()["delta_units"] >= 0.0


def test_inbox_backtest_and_data_quality(client):
    inb = client.get("/api/inbox?as_of=2026-12-15")
    assert inb.status_code == 200
    ij = inb.json()
    assert ij["total_unfiltered"] == (518 if HAS_REAL_DATA else 4)
    assert ij["reconciliation"]["matched_count"] > 0

    dq = client.get("/api/data-quality?as_of=2026-12-15&month=2026-12")
    assert dq.status_code == 200
    dj = dq.json()
    assert len(dj["issues"]) >= (10 if HAS_REAL_DATA else 5)
    assert "row_counts" in dj
    assert dj["row_counts"]["pack_receipts"] == 2205
    assert dj["row_counts"]["pack_quality_checks"] == 2181
    if HAS_REAL_DATA:
        assert dj["row_counts"]["receipts"] == 2196
        assert dj["row_counts"]["quality_checks"] == 2172
        assert "9 fewer each" in dj["row_counts"]["note"]
    else:
        assert "The app uses the files." in dj["row_counts"]["note"]

    bt = client.get("/api/backtest?as_of=2026-12-15")
    assert bt.status_code == 200
    assert len(bt.json()["november"]["models"]) == 3
    assert len(bt.json()["december_partial"]["models"]) == 3


def test_part_e_differentiators(client):
    # 1. Safe-to-promise date present on orders & order detail
    dash = client.get("/api/dashboard?as_of=2026-12-15&month=2026-12").json()
    assert all("safe_to_promise_note" in o for o in dash["orders"])
    first_so = dash["orders"][0]["so_id"]
    od = client.get(f"/api/orders/{first_so}?as_of=2026-12-15&month=2026-12").json()
    assert "safe_to_promise_date" in od and "safe_to_promise_note" in od

    # 2. Chase actions include deterministic call_message & PO details
    acts = client.get("/api/actions?as_of=2026-12-15&month=2026-12").json()["actions"]
    assert all(len(a["call_message"]) > 20 for a in acts)

    # 3. What changed since (strict per-date diff)
    diff = client.get("/api/diff?from_as_of=2026-12-14&to_as_of=2026-12-15&month=2026-12")
    assert diff.status_code == 200
    dj = diff.json()
    assert dj["from_as_of"] == "2026-12-14" and dj["to_as_of"] == "2026-12-15"
    assert "score_delta_pts" in dj and "new_top_actions" in dj

    # 4. Allocation policy comparison
    alloc = client.get("/api/allocation-compare?as_of=2026-12-15&month=2026-12")
    assert alloc.status_code == 200
    aj = alloc.json()
    assert aj["earliest_due_date"]["planned_units"] == aj["highest_value_first"]["planned_units"]
    assert len(aj["why_policy_matters"]) > 20


def test_start_now_and_same_truck_evidence(client):
    from datetime import date, timedelta

    sn = client.get("/api/start-now?as_of=2026-12-15&month=2027-01")
    assert sn.status_code == 200
    sj = sn.json()
    acts = client.get("/api/actions?as_of=2026-12-15&month=2027-01").json()["actions"]
    acts_by_id = {a["action_id"]: a for a in acts}

    as_of_d = date(2026, 12, 15)
    assert sj["total_items"] == len(sj["items"])
    for item in sj["items"]:
        # 1. Order-by date math exactness
        eb = date.fromisoformat(item["earliest_build_date"])
        ob = date.fromisoformat(item["order_by_date"])
        assert ob == eb - timedelta(days=item["effective_lead_days"])
        assert item["is_overdue"] is (ob < as_of_d)
        # 2. Honest low-data labeling
        if not item["has_enough_history"]:
            assert "Not enough history" in item["lead_time_display"]
        # 3. Exact consistency with Chase List
        assert item["action_id"] in acts_by_id
        ca = acts_by_id[item["action_id"]]
        assert item["units_unlocked"] == ca["units_unlocked"]
        assert item["value_unlocked_inr"] == ca["value_unlocked_inr"]
        assert item["owner"] == ca["owner"]

    # Same-truck evidence on PO detail
    po_id = "PO-5427" if HAS_REAL_DATA else "PO-F-OPEN"
    po = client.get(f"/api/purchase-orders/{po_id}?as_of=2026-12-15&month=2026-12").json()
    assert "same_truck_evidence" in po
    ste = po["same_truck_evidence"]
    assert 0.0 <= ste["same_truck_share_pct"] <= 100.0
    assert ste["this_po_parts"] >= 1
    assert "part(s)" in ste["explanation"]


def test_chase_confidence_and_affected_orders(client):
    from app.engine.chase import _action_confidence

    assert _action_confidence("Approve BOM", None, 0.85) == "High"
    assert _action_confidence("Approve PO", 5, 0.90) == "High"
    assert _action_confidence("Chase Vendor", 4, 0.70) == "Medium"
    assert _action_confidence("Chase Vendor", 2, 0.70) == "Low"
    assert _action_confidence("Raise PO", None, 0.50) == "Low"

    acts = client.get("/api/actions?as_of=2026-12-15&month=2026-12").json()["actions"]
    assert len(acts) > 0
    for a in acts:
        assert a["confidence"] in ("High", "Medium", "Low")
        assert a["affected_orders_count"] == len(a["affected_orders"])
        if a["action_type"] == "Raise PO":
            assert a["confidence"] == "Low"


def test_extras_shared_blockers_deferred_and_trend(client):
    # 1. Shared blockers on /api/actions
    act_resp = client.get("/api/actions?as_of=2026-12-15&month=2026-12").json()
    acts = act_resp["actions"]
    acts_by_id = {a["action_id"]: a for a in acts}
    sb = act_resp["shared_blockers"]
    assert len(sb["parts"]) <= 5
    assert len(sb["vendors"]) <= 5
    for bucket_name, key_field in (("parts", "rm_code"), ("vendors", "vendor_id")):
        for row in sb[bucket_name]:
            assert row["orders_count"] == len(row["orders"])
            assert row["top_action_id"] in acts_by_id
            matching = [a for a in acts if a[key_field] == row["key"]]
            union_orders = {so for a in matching for so in a["affected_orders"]}
            assert row["orders_count"] == len(union_orders)
            assert row["actions_count"] == len(matching)

    # 2. Deferred-lines list reconciles with Plan Integrity totals
    dash = client.get("/api/dashboard?as_of=2026-12-15&month=2026-12").json()
    pi = dash["plan_integrity"]
    detail = pi["deferred_out_detail"]
    assert len(detail) == pi["deferred_out_lines"]
    assert round(sum(d["planned_qty"] for d in detail), 2) == round(pi["deferred_out_units"], 2)
    for d in detail:
        assert d["original_due_date"] <= "2026-12-31"
        assert d["moved_to_date"].startswith("2027-01-")
        if d["has_unknown_price"]:
            assert d["value_inr"] is None

    # 3. Readiness trend final point matches headline & respects as_of / draft status
    tr = client.get("/api/readiness/trend?as_of=2026-12-15&month=2026-12").json()
    assert tr["points"][-1]["as_of"] == "2026-12-15"
    assert tr["points"][-1]["expected_pct"] == round(dash["metrics"]["expected_pct"], 2)
    assert tr["headline_expected_pct"] == round(dash["metrics"]["expected_pct"], 2)
    assert all(pt["as_of"] <= "2026-12-15" for pt in tr["points"])
    if HAS_REAL_DATA:
        assert [pt["as_of"] for pt in tr["points"]] == ["2026-12-07", "2026-12-14", "2026-12-15"]
        # Nov 1 is Sunday before first Monday (Nov 2) -> single point + honest note
        tr_nov = client.get("/api/readiness/trend?as_of=2026-11-01&month=2026-11").json()
        nov_dash = client.get("/api/dashboard?as_of=2026-11-01&month=2026-11").json()
        assert len(tr_nov["points"]) == 1
        assert tr_nov["points"][0]["expected_pct"] == round(nov_dash["metrics"]["expected_pct"], 2)
        assert tr_nov["omitted_reason"]
        # Jan 2027 is draft -> omits earlier points + honest note
        tr_jan = client.get("/api/readiness/trend?as_of=2026-12-15&month=2027-01").json()
        jan_dash = client.get("/api/dashboard?as_of=2026-12-15&month=2027-01").json()
        assert tr_jan["is_plan_final"] is False
        assert tr_jan["points"][-1]["expected_pct"] == round(jan_dash["metrics"]["expected_pct"], 2)
        assert "draft" in tr_jan["omitted_reason"].lower()

