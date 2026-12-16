from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.api.routes import _EVAL_CACHE
from app.db.models import Base
from app.db.session import get_db
from app.ingest.loader import ingest_all
from app.main import app

DATA_DIR = Path(__file__).resolve().parents[2] / "data"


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
    ingest_all(db, DATA_DIR, force=True)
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
    assert m["planned_units"] == 25250.0
    assert m["has_unknown_price"] is True
    assert m["unknown_price_units"] == 800.0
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

    pd = client.get("/api/products/CH-60-BB?as_of=2026-12-15&month=2026-12")
    assert pd.status_code == 200

    mat = client.get("/api/materials/RM-IGN-0001?as_of=2026-12-15&month=2026-12")
    assert mat.status_code == 200

    po = client.get("/api/purchase-orders/PO-5427?as_of=2026-12-15&month=2026-12")
    assert po.status_code == 200

    sup = client.get("/api/suppliers?as_of=2026-12-15")
    assert sup.status_code == 200
    assert len(sup.json()["suppliers"]) == 32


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
    assert ij["total_unfiltered"] == 518
    assert ij["reconciliation"]["matched_count"] > 0

    dq = client.get("/api/data-quality?as_of=2026-12-15&month=2026-12")
    assert dq.status_code == 200
    assert len(dq.json()["issues"]) >= 10

    bt = client.get("/api/backtest?as_of=2026-12-15")
    assert bt.status_code == 200
    assert len(bt.json()["november"]["models"]) == 3
    assert len(bt.json()["december_partial"]["models"]) == 3
