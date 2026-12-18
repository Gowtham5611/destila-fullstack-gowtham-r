import pytest

from tests.fixtures import HAS_REAL_DATA


def pytest_runtest_setup(item: pytest.Item) -> None:
    if item.get_closest_marker("requires_data") and not HAS_REAL_DATA:
        pytest.skip("Real Destila data/ directory not mounted in CI (covered locally; fixture invariants run in CI)")
