from datetime import date

import pytest
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from app.db.models import Base, ProductionActual
from app.engine.backtest import fit_calibration_on_history, run_backtest_eval
from app.engine.types import ActualItem, bundle_to_engine_data
from app.ingest.loader import ingest_all
from app.repositories.as_of_repo import AsOfRepository
from tests.fixtures import get_active_data_dir, get_fixture_data_dir


@pytest.fixture(scope="module")
def bt_env():
    engine = create_engine("sqlite:///:memory:", connect_args={"check_same_thread": False})
    Base.metadata.create_all(bind=engine)
    db = sessionmaker(bind=engine)()
    ingest_all(db, get_active_data_dir(), force=True)
    repo = AsOfRepository(db)
    full_acts = [ActualItem(a.build_date, a.so_id, a.fg_code, a.built_qty) for a in db.query(ProductionActual).all()]
    yield repo, full_acts
    db.close()


@pytest.mark.requires_data
def test_november_and_december_backtest_out_of_sample(bt_env):
    repo, full_acts = bt_env
    oct_d = bundle_to_engine_data(repo.get_snapshot_bundle(date(2026, 10, 5), "2026-10"), "2026-10")
    nov_d = bundle_to_engine_data(repo.get_snapshot_bundle(date(2026, 11, 1), "2026-11"), "2026-11")
    dec1_d = bundle_to_engine_data(repo.get_snapshot_bundle(date(2026, 12, 1), "2026-12"), "2026-12")

    cal_oct = fit_calibration_on_history([(oct_d, date(2026, 10, 31), full_acts)])
    nov_res = run_backtest_eval(nov_d, date(2026, 11, 30), full_acts, cal_oct)

    assert len(nov_res["models"]) == 3
    v0, v1, v2 = nov_res["models"]
    assert v0["planned_units"] == 21800.0
    assert v1["actual_units"] == 11770.0
    # Reliability buckets cover the 5 intervals
    assert len(v1["reliability_buckets"]) == 5

    cal_oct_nov = fit_calibration_on_history([(oct_d, date(2026, 10, 31), full_acts), (nov_d, date(2026, 11, 30), full_acts)])
    dec_res = run_backtest_eval(dec1_d, date(2026, 12, 14), full_acts, cal_oct_nov)
    assert len(dec_res["models"]) == 3
    assert dec_res["models"][1]["planned_units"] == 10650.0


def test_backtest_pipeline_fixture():
    """Run Oct-only calibration -> Nov eval & Dec eval on the invented CI fixture."""
    engine = create_engine("sqlite:///:memory:", connect_args={"check_same_thread": False})
    Base.metadata.create_all(bind=engine)
    db = sessionmaker(bind=engine)()
    try:
        ingest_all(db, get_fixture_data_dir(), force=True)
        repo = AsOfRepository(db)
        full_acts = [ActualItem(a.build_date, a.so_id, a.fg_code, a.built_qty) for a in db.query(ProductionActual).all()]
        oct_d = bundle_to_engine_data(repo.get_snapshot_bundle(date(2026, 10, 5), "2026-10"), "2026-10")
        nov_d = bundle_to_engine_data(repo.get_snapshot_bundle(date(2026, 11, 1), "2026-11"), "2026-11")
        cal_oct = fit_calibration_on_history([(oct_d, date(2026, 10, 31), full_acts)])
        nov_res = run_backtest_eval(nov_d, date(2026, 11, 30), full_acts, cal_oct)
        assert len(nov_res["models"]) == 3
        assert len(nov_res["models"][1]["reliability_buckets"]) == 5
        assert nov_res["models"][1]["actual_units"] == 80.0
    finally:
        db.close()
