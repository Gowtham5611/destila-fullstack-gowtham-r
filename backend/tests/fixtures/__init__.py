import os
import tempfile
from pathlib import Path

from .sample_dataset import materialize_fixture_csvs

REAL_DATA_DIR = Path(__file__).resolve().parents[3] / "data"
HAS_REAL_DATA = (REAL_DATA_DIR / "tables" / "sales_orders.csv").exists()
IS_CI = os.getenv("CI", "").lower() in ("1", "true", "yes")

_TMP_FIXTURE_HANDLE: tempfile.TemporaryDirectory[str] | None = None
_FIXTURE_DIR: Path | None = None


def get_fixture_data_dir() -> Path:
    """Materialize the invented CI fixture CSVs once per pytest process."""
    global _TMP_FIXTURE_HANDLE, _FIXTURE_DIR
    if _FIXTURE_DIR is None:
        _TMP_FIXTURE_HANDLE = tempfile.TemporaryDirectory(prefix="destila_fixture_")
        _FIXTURE_DIR = materialize_fixture_csvs(Path(_TMP_FIXTURE_HANDLE.name))
    return _FIXTURE_DIR


def get_active_data_dir() -> Path:
    """Use real data/ locally when mounted, otherwise fall back to invented fixtures."""
    return REAL_DATA_DIR if HAS_REAL_DATA else get_fixture_data_dir()


__all__ = ["HAS_REAL_DATA", "IS_CI", "REAL_DATA_DIR", "get_active_data_dir", "get_fixture_data_dir", "materialize_fixture_csvs"]
