import re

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


@pytest.mark.parametrize(
    "as_of,month",
    [
        ("2026-10-05", "2026-10"),
        ("2026-11-01", "2026-11"),
        ("2026-12-01", "2026-12"),
        ("2026-12-15", "2026-12"),
        ("2026-12-15", "2027-01"),
    ],
)
def test_reconciliation_across_all_ui_dates(client, as_of, month):
    d = client.get(f"/api/dashboard?as_of={as_of}&month={month}").json()
    m = d["metrics"]

    assert m["planned_units"] > 0
    assert m["planned_units"] == pytest.approx(sum(x["metrics"]["planned_units"] for x in d["days"]), abs=0.05)
    assert m["planned_units"] == pytest.approx(sum(x["metrics"]["planned_units"] for x in d["orders"]), abs=0.05)
    assert m["planned_units"] == pytest.approx(sum(x["metrics"]["planned_units"] for x in d["products"]), abs=0.05)

    assert m["expected_units"] == pytest.approx(sum(x["metrics"]["expected_units"] for x in d["days"]), abs=0.1)
    assert m["expected_units"] == pytest.approx(sum(x["metrics"]["expected_units"] for x in d["orders"]), abs=0.1)
    assert m["expected_units"] == pytest.approx(sum(x["metrics"]["expected_units"] for x in d["products"]), abs=0.1)

    if m["can_build_today_units"] is not None:
        assert m["can_build_today_units"] == pytest.approx(
            sum(x["metrics"]["can_build_today_units"] or 0 for x in d["days"]), abs=0.1
        )
        assert m["can_build_today_units"] == pytest.approx(
            sum(x["metrics"]["can_build_today_units"] or 0 for x in d["orders"]), abs=0.1
        )


def test_nov1_and_dec1_never_show_future_dates_or_wrong_month_days(client):
    for as_of, month in [("2026-10-05", "2026-10"), ("2026-11-01", "2026-11"), ("2026-12-01", "2026-12")]:
        dash = client.get(f"/api/dashboard?as_of={as_of}&month={month}").json()
        # Drill-down days must strictly belong to the selected plan month
        for day_row in dash["days"]:
            assert day_row["build_date"].startswith(f"{month}-")
        # Prediction explanations must never reference a date > as_of in "built before" or "2026-12-15"
        assert "2026-12-15" not in dash["headline_sentence"]
        for order in dash["orders"]:
            for match in re.findall(r"before (\d{4}-\d{2}-\d{2})", order["why_sentence"]):
                assert match <= as_of
            assert "2026-12-15" not in order["why_sentence"]

        days_resp = client.get(f"/api/readiness/days?as_of={as_of}&month={month}").json()
        assert all(d["build_date"].startswith(f"{month}-") for d in days_resp["days"])


def test_status_consistency_ready_never_paired_with_short_reason(client):
    readiness = client.get("/api/readiness?as_of=2026-12-15&month=2026-12").json()
    for line in readiness["lines"]:
        if "Short on" in line["why_sentence"] or "behind plan" in line["why_sentence"] or "Blocked" in line["why_sentence"]:
            assert line["primary_blocker"] not in ("Ready", "Completed")
            assert line["expected_units"] < line["planned_qty"] or line["so_status"] == "cancelled"


def test_inbox_fixed_export_date_and_reconciliation_at_dec15(client):
    # Even when viewing as_of=2026-11-01, the inbox is the fixed 2026-12-15 export reconciled against 2026-12-15
    inb_nov = client.get("/api/inbox?as_of=2026-11-01").json()
    inb_dec = client.get("/api/inbox?as_of=2026-12-15").json()
    assert inb_nov["export_date"] == "2026-12-15"
    assert inb_nov["reconciliation"]["matched_count"] == inb_dec["reconciliation"]["matched_count"]
    assert inb_dec["reconciliation"]["matched_count"] >= (450 if HAS_REAL_DATA else 1)


def test_inbox_value_not_double_counted_across_parts(client):
    inb = client.get("/api/inbox?as_of=2026-12-15").json()
    # Multiple short parts for the same (so_id, fg_code, build_date) share the same line value_at_risk:
    # unique line exposure (Rs 34.80 Cr) must be strictly less than naive 518-row sum (Rs 179.72 Cr)
    # and must equal sum of customer deduplicated exposure.
    assert inb["unique_value_at_risk_inr"] < inb["raw_row_sum_inr"]
    assert inb["unique_value_at_risk_inr"] == pytest.approx(
        sum(inb["value_at_risk_by_customer"].values()), abs=1.0
    )
    assert inb["december_unique_value_at_risk_inr"] <= inb["unique_value_at_risk_inr"]


def test_suppliers_zero_deliveries_honest_none(client):
    sup_resp = client.get("/api/suppliers?as_of=2026-10-05&month=2026-10").json()
    zero_vendors = [s for s in sup_resp["suppliers"] if s["n_deliveries"] == 0]
    assert len(zero_vendors) > 0
    for s in zero_vendors:
        assert s["median_delay_days"] is None
        assert s["p90_delay_days"] is None
        assert s["on_time_rate_pct"] is None
        assert s["quality_pass_rate_pct"] is None
        assert s["assumed_lane_delay_days"] is not None
        assert s["assumed_lane_pass_rate_pct"] is not None


def test_inbox_stage_order(client):
    expected_order = [
        "BOM not approved",
        "PO not raised",
        "PO awaiting approval",
        "PO raised (with supplier)",
        "Partly received",
        "In quality check",
        "Received short",
    ]
    inb = client.get("/api/inbox?as_of=2026-12-15").json()
    stages = inb["facets"]["stages"]
    counts_keys = list(inb["counts_by_stage"].keys())
    # Must match canonical subsequence (all 7 stages present on full dataset)
    indices = [expected_order.index(s) for s in stages]
    assert indices == sorted(indices)
    assert [expected_order.index(k) for k in counts_keys] == sorted(expected_order.index(k) for k in counts_keys)
    assert "Received, short" not in stages
    if HAS_REAL_DATA:
        assert stages == expected_order
        assert counts_keys == expected_order
        rshort = client.get("/api/inbox?as_of=2026-12-15&stage=Received%20short").json()
        assert rshort["total_filtered"] == inb["counts_by_stage"]["Received short"]
