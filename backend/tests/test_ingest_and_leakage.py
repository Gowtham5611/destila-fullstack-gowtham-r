from datetime import date, datetime

import pytest
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from app.db.models import (
    Base,
    DataQualityIssue,
    ProductionActual,
    PurchaseOrder,
    PurchaseOrderLine,
    QualityCheck,
    Receipt,
)
from app.ingest.loader import ingest_all
from app.repositories.as_of_repo import AsOfRepository
from tests.fixtures import get_active_data_dir, get_fixture_data_dir


@pytest.fixture(scope="module")
def db_session():
    engine = create_engine("sqlite:///:memory:", connect_args={"check_same_thread": False})
    Base.metadata.create_all(bind=engine)
    Session = sessionmaker(bind=engine)
    db = Session()
    ingest_all(db, get_active_data_dir(), force=True)
    yield db
    db.close()


@pytest.mark.requires_data
def test_ingest_counts_and_dedup(db_session):
    assert db_session.query(PurchaseOrderLine).count() == 2159
    assert db_session.query(ProductionActual).count() == 325
    assert db_session.query(Receipt).count() == 2196
    assert db_session.query(QualityCheck).count() == 2172


def test_ingest_dedup_and_anomalies_fixture():
    """Always runs in CI + locally against invented fixture CSVs."""
    engine = create_engine("sqlite:///:memory:", connect_args={"check_same_thread": False})
    Base.metadata.create_all(bind=engine)
    db = sessionmaker(bind=engine)()
    try:
        ingest_all(db, get_fixture_data_dir(), force=True)
        # 6 raw rows in fixture purchase_order_lines minus 1 exact duplicate PO-F-OPEN-1
        assert db.query(PurchaseOrderLine).count() == 5
        # Cancelled SO, missing price, unapproved PO, duplicate PO line, waiting IQC recorded cleanly
        issue_counts = {i.code: i.affected_count for i in db.query(DataQualityIssue).all()}
        assert issue_counts["DUP_PO_LINES"] == 1
        assert issue_counts["MULTI_BATCH_ACTUALS"] == 1
        assert issue_counts["MISSING_SO_LINE_PRICE"] >= 1
        assert issue_counts["CANCELLED_SO_IN_PLAN"] == 1
        assert issue_counts["PENDING_BOM"] == 1
        assert issue_counts["UNAPPROVED_POS"] == 1
        assert issue_counts["RECEIPTS_WAITING_IQC"] == 1
    finally:
        db.close()


def test_strict_as_of_leakage_real_data(db_session):
    repo = AsOfRepository(db_session)
    for as_of, month in [(date(2026, 11, 1), "2026-11"), (date(2026, 12, 1), "2026-12"), (date(2026, 12, 15), "2026-12")]:
        bundle = repo.get_snapshot_bundle(as_of=as_of, month=month)
        cutoff_dt = datetime.combine(as_of, datetime.min.time())

        for po in bundle.purchase_orders.values():
            assert po.created_at < cutoff_dt
            if po.approved_at is not None:
                assert po.approved_at < cutoff_dt

        for rec in bundle.receipts:
            assert rec.grn_date < as_of
            if rec.gate_date is not None:
                assert rec.gate_date < as_of

        for qc in bundle.quality_checks.values():
            assert qc.checked_at < cutoff_dt

        for act in bundle.actuals:
            assert act.build_date < as_of

        if bundle.snapshot_date is not None:
            assert bundle.snapshot_date <= as_of


def test_as_of_masks_future_approval_and_future_qc(db_session):
    """Prove rows dated >= as_of (including exact boundary == as_of) never leak into bundle."""
    repo = AsOfRepository(db_session)
    as_of = date(2026, 11, 1)

    # Verify DB actually HAS records on/after 2026-11-01 that were filtered out
    future_recs = db_session.query(Receipt).filter(Receipt.grn_date >= as_of).count()
    future_qcs = db_session.query(QualityCheck).filter(QualityCheck.checked_at >= datetime(2026, 11, 1)).count()
    future_pos = db_session.query(PurchaseOrder).filter(PurchaseOrder.created_at >= datetime(2026, 11, 1)).count()
    assert future_recs > 0 and future_qcs > 0 and future_pos > 0

    bundle = repo.get_snapshot_bundle(as_of=as_of, month="2026-11")
    # Latest snapshot <= 2026-11-01 is 2026-10-26
    assert bundle.has_snapshot is True
    assert bundle.snapshot_date == date(2026, 10, 26)

    # Check POs created before 2026-11-01 whose approved_at >= 2026-11-01 are masked as draft/unapproved
    masked_expected = (
        db_session.query(PurchaseOrder)
        .filter(
            PurchaseOrder.created_at < datetime(2026, 11, 1),
            PurchaseOrder.approved_at >= datetime(2026, 11, 1),
        )
        .all()
    )
    assert len(masked_expected) > 0
    for raw_po in masked_expected:
        scoped_po = bundle.purchase_orders[raw_po.po_id]
        assert scoped_po.approved_at is None
        assert scoped_po.status == "draft"


def test_missing_snapshot_before_oct5_is_unknown(db_session):
    repo = AsOfRepository(db_session)
    bundle = repo.get_snapshot_bundle(as_of=date(2026, 10, 1), month="2026-10")
    assert bundle.has_snapshot is False
    assert bundle.snapshot_date is None
    assert bundle.inventory_rows == []


def test_lead_time_p90_ignores_future_receipts(db_session):
    from app.engine.supplier_model import build_supplier_model
    from app.engine.types import ScoreParameters, bundle_to_engine_data

    repo = AsOfRepository(db_session)
    # Earlier as_of (2026-10-05) has fewer receipts than 2026-12-15; no future receipts may leak into lead time
    d_early = bundle_to_engine_data(repo.get_snapshot_bundle(date(2026, 10, 5), "2026-10"), "2026-10")
    sm_early = build_supplier_model(d_early, ScoreParameters())
    assert all(r.grn_date < date(2026, 10, 5) for r in d_early.receipts)
    # Every vendor with <5 deliveries before Oct 5 must NOT have p90_usable_lead_days filled from later deliveries
    for vs in sm_early.vendor_stats.values():
        if vs.n_deliveries < 5:
            assert vs.p90_usable_lead_days is None
