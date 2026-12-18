from datetime import date, datetime

import pytest
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from app.db.models import Base
from app.engine.chase import compute_chase_list
from app.engine.readiness import evaluate_readiness
from app.engine.types import (
    BomItem,
    EngineData,
    PlanItem,
    PoInfo,
    PoLineInfo,
    QcInfo,
    ReceiptInfo,
    SimulationOverrides,
    VendorInfo,
    bundle_to_engine_data,
)
from app.ingest.loader import ingest_all
from app.repositories.as_of_repo import AsOfRepository
from tests.fixtures import get_active_data_dir


def _make_base_data(**kwargs) -> EngineData:
    defaults = dict(
        as_of=date(2026, 12, 15),
        month="2026-12",
        snapshot_date=date(2026, 12, 15),
        has_snapshot=True,
        customers={"C1": ("Cust One", "Retail")},
        vendors={"V1": VendorInfo("V1", "Vendor One", "India", "Domestic")},
        people={
            "P07": ("Manish Gupta", "Procurement", "Purchase head"),
            "P08": ("Rohan Mehta", "Procurement", "Buyer"),
            "P11": ("Tarun Joshi", "NPD", "NPD head"),
            "P14": ("Anjali Verma", "Quality", "IQC inspector"),
        },
        products={
            "FG1": ("Finished 1", "FG", "Chimney", "pcs"),
            "RM1": ("Raw 1", "RM", "Glass", "pcs"),
            "RM2": ("Raw 2", "RM", "Motor", "pcs"),
        },
        bom_by_fg={
            "FG1": [
                BomItem("FG1", "RM1", 2.0, "approved"),
                BomItem("FG1", "RM2", 1.0, "approved"),
            ]
        },
        sales_orders={"SO-1": ("C1", date(2026, 12, 20), "confirmed")},
        so_line_prices={("SO-1", "FG1"): 1000.0},
        all_plan_lines=[
            PlanItem("PL-1", "2026-12 final", "final", date(2026, 12, 20), "SO-1", "FG1", 10.0)
        ],
        plan_lines=[
            PlanItem("PL-1", "2026-12 final", "final", date(2026, 12, 20), "SO-1", "FG1", 10.0)
        ],
        actuals=[],
        purchase_orders={},
        purchase_order_lines=[],
        receipts=[],
        quality_checks={},
        reserved_stock={},
        free_stock={},
    )
    defaults.update(kwargs)
    return EngineData(**defaults)


def test_bom_math_and_limiting_part():
    # Needs 2 RM1 and 1 RM2 per FG1. Plan = 10 -> needs 20 RM1, 10 RM2.
    # Stock has 15 RM1 (floor(15/2)=7) and 100 RM2 (capped at 10) -> buildable = 7.
    data = _make_base_data(free_stock={"RM1": 15.0, "RM2": 100.0})
    res = evaluate_readiness(data, run_monte_carlo=False)
    assert res.totals.can_build_today_units == 7.0
    assert res.totals.expected_units == 7.0


def test_iqc_pending_not_usable_today():
    # 0 stock in warehouse, 20 RM1 + 10 RM2 received but NO quality check yet
    data = _make_base_data(
        purchase_orders={
            "PO-1": PoInfo("PO-1", "V1", "P08", "SO-1", datetime(2026, 12, 1), datetime(2026, 12, 1), "INR", "approved")
        },
        purchase_order_lines=[
            PoLineInfo("PO-1-1", "PO-1", "RM1", 20.0, 100.0, date(2026, 12, 14)),
            PoLineInfo("PO-1-2", "PO-1", "RM2", 10.0, 200.0, date(2026, 12, 14)),
        ],
        receipts=[
            ReceiptInfo("R-1", "PO-1-1", date(2026, 12, 13), date(2026, 12, 14), 20.0),
            ReceiptInfo("R-2", "PO-1-2", date(2026, 12, 13), date(2026, 12, 14), 10.0),
        ],
    )
    res = evaluate_readiness(data, run_monte_carlo=False)
    assert res.totals.can_build_today_units == 0.0
    assert res.totals.expected_units > 0.0  # expected to clear IQC before Dec 20


def test_unapproved_po_lower_than_approved_po():
    po_common = dict(
        purchase_order_lines=[
            PoLineInfo("PO-1-1", "PO-1", "RM1", 20.0, 100.0, date(2026, 12, 18)),
        ],
        free_stock={"RM2": 10.0},
    )
    d_app = _make_base_data(
        purchase_orders={
            "PO-1": PoInfo("PO-1", "V1", "P08", "SO-1", datetime(2026, 12, 10), datetime(2026, 12, 11), "INR", "approved")
        },
        **po_common,
    )
    d_unapp = _make_base_data(
        purchase_orders={
            "PO-1": PoInfo("PO-1", "V1", "P08", "SO-1", datetime(2026, 12, 10), None, "INR", "draft")
        },
        **po_common,
    )
    r_app = evaluate_readiness(d_app, run_monte_carlo=False)
    r_unapp = evaluate_readiness(d_unapp, run_monte_carlo=False)
    assert r_unapp.totals.expected_units < r_app.totals.expected_units


def test_reserved_stock_not_free_and_shared_stock_not_double_counted():
    # SO-1 due Dec 18 (needs 10 RM1), SO-2 due Dec 22 (needs 10 RM1)
    # Reserved for SO-1: 10 RM1. Free stock: 6 RM1. RM2 abundant.
    # SO-1 uses its 10 reserved -> builds 10. SO-2 gets ONLY the 6 free (cannot touch SO-1 reserved or double-count) -> builds 6!
    data = _make_base_data(
        bom_by_fg={"FG1": [BomItem("FG1", "RM1", 1.0, "approved")]},
        sales_orders={
            "SO-1": ("C1", date(2026, 12, 18), "confirmed"),
            "SO-2": ("C1", date(2026, 12, 22), "confirmed"),
        },
        so_line_prices={("SO-1", "FG1"): 1000.0, ("SO-2", "FG1"): 1000.0},
        plan_lines=[
            PlanItem("PL-1", "2026-12 final", "final", date(2026, 12, 20), "SO-1", "FG1", 10.0),
            PlanItem("PL-2", "2026-12 final", "final", date(2026, 12, 20), "SO-2", "FG1", 10.0),
        ],
        all_plan_lines=[
            PlanItem("PL-1", "2026-12 final", "final", date(2026, 12, 20), "SO-1", "FG1", 10.0),
            PlanItem("PL-2", "2026-12 final", "final", date(2026, 12, 20), "SO-2", "FG1", 10.0),
        ],
        reserved_stock={("RM1", "SO-1"): 10.0},
        free_stock={"RM1": 6.0},
    )
    res = evaluate_readiness(data, run_monte_carlo=False)
    by_so = {so_id: ag.can_build_today_units for so_id, ag, _, _, _ in res.order_groups}
    assert by_so["SO-1"] == 10.0
    assert by_so["SO-2"] == 6.0
    assert res.totals.can_build_today_units == 16.0


def test_missing_snapshot_is_unknown():
    data = _make_base_data(has_snapshot=False, snapshot_date=None)
    res = evaluate_readiness(data, run_monte_carlo=False)
    assert res.totals.can_build_today_units is None
    assert res.totals.can_build_today_pct is None


def test_pending_bom_blocks():
    data = _make_base_data(
        bom_by_fg={"FG1": [BomItem("FG1", "RM1", 1.0, "pending")]},
        free_stock={"RM1": 100.0, "RM2": 100.0},
    )
    res = evaluate_readiness(data, run_monte_carlo=False)
    assert res.totals.can_build_today_units == 0.0
    assert res.totals.expected_units == 0.0
    assert res.line_results[0].primary_blocker == "BOM not approved"


def test_partial_receipts_outstanding():
    # PO ordered 20 RM1, 12 passed QC (already in stock? Assume 0 in warehouse, only 8 outstanding on PO)
    data = _make_base_data(
        bom_by_fg={"FG1": [BomItem("FG1", "RM1", 1.0, "approved")]},
        purchase_orders={
            "PO-1": PoInfo("PO-1", "V1", "P08", "SO-1", datetime(2026, 12, 1), datetime(2026, 12, 1), "INR", "approved")
        },
        purchase_order_lines=[PoLineInfo("PO-1-1", "PO-1", "RM1", 20.0, 100.0, date(2026, 12, 18))],
        receipts=[ReceiptInfo("R-1", "PO-1-1", date(2026, 12, 10), date(2026, 12, 11), 12.0)],
        quality_checks={"R-1": QcInfo("R-1", datetime(2026, 12, 12, 10, 0), 12.0, 0.0)},
        free_stock={"RM1": 0.0},
    )
    res = evaluate_readiness(data, run_monte_carlo=False)
    # Only 8 units remain outstanding on PO-1-1 (20 - 12 passed), so expected_units <= 8
    assert res.totals.expected_units <= 8.0


def test_real_december_reconciliation_monotonicity_and_chase():
    engine = create_engine("sqlite:///:memory:", connect_args={"check_same_thread": False})
    Base.metadata.create_all(bind=engine)
    Session = sessionmaker(bind=engine)
    db = Session()
    try:
        ingest_all(db, get_active_data_dir(), force=True)
        repo = AsOfRepository(db)
        bundle = repo.get_snapshot_bundle(as_of=date(2026, 12, 15), month="2026-12")
        data = bundle_to_engine_data(bundle, "2026-12")

        base = evaluate_readiness(data, run_monte_carlo=True)
        # 1. Reconciliation: month = sum of days = sum of orders = sum of products
        assert base.totals.planned_units == pytest.approx(sum(d[2].planned_units for d in base.day_groups), abs=0.01)
        assert base.totals.planned_units == pytest.approx(sum(o[1].planned_units for o in base.order_groups), abs=0.01)
        assert base.totals.planned_units == pytest.approx(sum(p[1].planned_units for p in base.product_groups), abs=0.01)

        assert base.totals.expected_units == pytest.approx(sum(d[2].expected_units for d in base.day_groups), abs=0.05)
        assert base.totals.expected_units == pytest.approx(sum(o[1].expected_units for o in base.order_groups), abs=0.05)
        assert base.totals.expected_units == pytest.approx(sum(p[1].expected_units for p in base.product_groups), abs=0.05)

        assert base.totals.can_build_today_units == pytest.approx(sum(d[2].can_build_today_units or 0 for d in base.day_groups), abs=0.05)
        assert base.totals.can_build_today_units == pytest.approx(sum(o[1].can_build_today_units or 0 for o in base.order_groups), abs=0.05)

        # 2. Simulate no-change equals baseline identically (including Monte Carlo)
        sim_same = evaluate_readiness(data, overrides=SimulationOverrides(), run_monte_carlo=True)
        assert sim_same.totals.expected_units == base.totals.expected_units
        assert sim_same.totals.low_units == base.totals.low_units
        assert sim_same.totals.high_units == base.totals.high_units

        # 3. Monotonicity: more free stock never lowers score
        rm_keys = [code for code, p in data.products.items() if p[1] == "RM"]
        extra_stock = {rm: 500.0 for rm in rm_keys[:2]}
        sim_more = evaluate_readiness(
            data,
            overrides=SimulationOverrides(add_free_stock=extra_stock),
            run_monte_carlo=False,
        )
        assert sim_more.totals.expected_units >= base.totals.expected_units

        # 4. Every chase action maps to a real blocker unlocking > 0 units
        actions = compute_chase_list(data, base)
        assert len(actions) > 0
        for act in actions:
            assert act.units_unlocked > 0
            assert act.owner != ""
            assert act.action_type in {"Approve BOM", "Approve PO", "Clear IQC", "Chase Vendor", "Raise PO"}
    finally:
        db.close()


def test_monte_carlo_fixed_seed_two_calls_equal():
    engine = create_engine("sqlite:///:memory:", connect_args={"check_same_thread": False})
    Base.metadata.create_all(bind=engine)
    Session = sessionmaker(bind=engine)
    db = Session()
    try:
        ingest_all(db, get_active_data_dir(), force=True)
        repo = AsOfRepository(db)
        bundle = repo.get_snapshot_bundle(as_of=date(2026, 12, 15), month="2026-12")
        data = bundle_to_engine_data(bundle, "2026-12")

        r1 = evaluate_readiness(data, run_monte_carlo=True)
        r2 = evaluate_readiness(data, run_monte_carlo=True)
        assert r1.totals.low_units == r2.totals.low_units
        assert r1.totals.high_units == r2.totals.high_units
        assert r1.totals.expected_units == r2.totals.expected_units
        assert r1.totals.low_pct == r2.totals.low_pct
        assert r1.totals.high_pct == r2.totals.high_pct
    finally:
        db.close()
