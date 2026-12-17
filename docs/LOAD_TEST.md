# Destila Factory Readiness Intelligence — 100-User Load Test Report

**Date:** 2026-12-17  
**Target Server:** FastAPI (`app.main:app`) on Uvicorn (`--workers 4`, `127.0.0.1:18000`)  
**Workload Mix (`scripts/load_test.py` / `scripts/locustfile.py`):** 100 concurrent virtual users (`--procs 4`, 25 VUs/process, 0.15–0.45s think time) across 12 realistic routes (`4x` Dashboard Overview, `4x` Drill-Down days/orders/order detail/product detail, `2x` Chase Actions, `2x` Value Chain Inbox unfiltered & filtered, `1x` What-If Simulation, `1x` Back-Test, `1x` Data Quality, `1x` Suppliers).

---

## Before vs. After (100 Concurrent Virtual Users, 20s Window)

| Metric | Before (sync routes + `Depends(get_db)` + per-req JSON/GZip) | After (`async` + pre-compressed LRU + pure ASGI middleware) | Improvement |
| --- | --- | --- | --- |
| **Virtual Users** | 100 | 100 | — |
| **Total Requests (20s)** | 596 | 5,809 | **9.7x** |
| **Throughput (RPS)** | 27.0 req/s | **272.3 req/s** | **10.1x** |
| **Error Rate** | 0.0% (5.3% earlier before FG code fix) | **0.0% (0 / 5,809)** | **Target `< 1%` met** |
| **Overall p50 Latency** | 2,207.2 ms | **14.0 ms** | **157.7x faster** |
| **Overall p95 Latency** | 8,312.7 ms | **101.4 ms** | **82.0x faster** |
| **`GET /api/dashboard` p95** | 8,442.2 ms | **105.5 ms** | **Target `< 300 ms` met** |
| **`POST /api/simulate` p95 (cached preset)** | 8,004.0 ms | **91.0 ms** | **Target `< 1.5 s` met** |

---

## Per-Endpoint Results (After Hardening, 100 VUs)

| Endpoint | Requests | Errors | Error % | p50 (ms) | p95 (ms) | p99 (ms) | Max (ms) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `GET /api/dashboard (cached)` | 1,480 | 0 | 0.0% | 14.5 | 105.5 | 272.6 | 880.3 |
| `GET /api/actions` | 706 | 0 | 0.0% | 14.0 | 111.9 | 288.5 | 584.5 |
| `GET /api/inbox` | 393 | 0 | 0.0% | 14.1 | 90.1 | 271.1 | 610.8 |
| `GET /api/inbox (filtered)` | 363 | 0 | 0.0% | 14.4 | 94.6 | 178.0 | 302.0 |
| `GET /api/data-quality` | 377 | 0 | 0.0% | 13.7 | 96.4 | 232.0 | 557.9 |
| `GET /api/suppliers` | 369 | 0 | 0.0% | 13.7 | 93.3 | 311.6 | 606.8 |
| `GET /api/orders/{id}` | 363 | 0 | 0.0% | 13.2 | 110.3 | 339.3 | 408.2 |
| `GET /api/backtest` | 362 | 0 | 0.0% | 13.2 | 120.7 | 453.2 | 493.5 |
| `GET /api/orders` | 357 | 0 | 0.0% | 14.2 | 97.8 | 304.4 | 371.5 |
| `POST /api/simulate` | 356 | 0 | 0.0% | 13.8 | 91.0 | 265.0 | 505.6 |
| `GET /api/products/{code}` | 342 | 0 | 0.0% | 15.3 | 86.6 | 222.1 | 336.4 |
| `GET /api/readiness/days` | 341 | 0 | 0.0% | 15.1 | 103.4 | 324.5 | 591.2 |
| **ALL ENDPOINTS** | **5,809** | **0** | **0.0%** | **14.0** | **101.4** | — | — |

---

## Root Causes Diagnosed & Fixed

1. **`Depends(get_db)` on `def` handlers + Pydantic `.model_dump()` per request:** Opening SQLite sessions and re-encoding 50–150 KB JSON + `GZip` on every GET burned ~120 ms CPU per call and saturated the AnyIO threadpool. Moving cache checks into `async def` handlers serving pre-compressed `(raw, gzip)` pairs from `SingleFlightCache` reduced in-server cached handler latency (`avg_ms` in `/api/metrics`) to **0.93–1.36 ms**.
2. **`BaseHTTPMiddleware` overhead:** Starlette's `@app.middleware("http")` buffered bodies and created per-request streaming tasks; replacing it with pure-ASGI `ObservabilityAndSecurityMiddleware` removed the wrapper overhead while retaining `X-Request-ID`, security headers, rate limiting, `/metrics`, and structured JSON logs.
3. **`POST /api/simulate` caching:** Caching serialized simulation responses by canonical payload key prevents redundant 500-draw Monte Carlo runs on repeated presets and slider reverts; cold uncached `POST /api/simulate` takes **~531–941 ms** single-request (`test_perf_and_counterfactual.py`).

## Known Limits (Honest Assessment)

- **Uncached `POST /api/simulate` burst ceiling:** A novel, uncached What-If scenario runs 500 NumPy Monte Carlo draws + full counterfactual chase evaluation (~0.53s CPU). On 4 workers, throughput for *strictly unique, uncached* simulations saturates near ~7–8 simulations/sec; heavier concurrent uncached bursts would queue unless offloaded to an async worker queue or Redis-backed shared cache.
- **Process-local HTTP cache & rate limiter:** `SingleFlightCache`'s in-memory LRU and `_RateLimiter` live per worker process (`gunicorn --workers 4`). Multi-node horizontal scaling would require Redis for shared simulation caching and global rate limiting.
- **Windows tool note:** Local `locust` failed on this Windows host because Application Control blocks `_gevent_c_waiter.pyd`, so we executed the identical endpoint/VU mix with `scripts/load_test.py` (`asyncio` + `httpx`, `--procs 4`) while retaining `scripts/locustfile.py` for Linux/Docker CI. Similarly, `DESTILA_RATE_LIMIT_PER_MIN` was set to `500000` during single-IP loopback load testing (default production limit is `12000` req/min per client IP).
