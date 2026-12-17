# Hardening Log (`docs/HARDENING_LOG.md`)

## Priority 0 — Profile & Fix Slowness
1. Profiled all 14 endpoints with `cProfile` and `TestClient`: found `compute_chase_list` (`43.0s`), repeated 32k-row ORM loads (`3.5s/req`), uncached 45-point back-test calibration (`30.6s`), and Python-loop Monte Carlo (`1.8s`).
2. Vectorized `SupplierModel` (`bisect` $O(\log N)$ CDFs + NumPy day-offset Monte Carlo), converted `compute_chase_list` to exact incremental deltas on affected lines (`10.2ms`), and fixed a `clear_iqc_po_ids` pool-credit bug caught by counterfactual-equality testing.
3. Added `ImmutableMemoryStore` + composite DB indexes + `SingleFlightCache` (LRU + disk + per-key lock) pre-warmed at startup, plus `GZipMiddleware`, `ETag`/`Cache-Control`, and list pagination.
4. Measured AFTER latencies: warm endpoints `10.8–38.1 ms` (budget `<300 ms`), cold dashboard/simulate `484–941 ms` (budget `<2 s`).
5. Verified with `pytest backend/tests/test_perf_and_counterfactual.py` (`3/3` passed) and full backend suite.
