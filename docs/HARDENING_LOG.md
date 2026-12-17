# Hardening Log (`docs/HARDENING_LOG.md`)

## Priority 0 — Profile & Fix Slowness
1. Profiled all 14 endpoints with `cProfile` and `TestClient`: found `compute_chase_list` (`43.0s`), repeated 32k-row ORM loads (`3.5s/req`), uncached 45-point back-test calibration (`30.6s`), and Python-loop Monte Carlo (`1.8s`).
2. Vectorized `SupplierModel` (`bisect` $O(\log N)$ CDFs + NumPy day-offset Monte Carlo), converted `compute_chase_list` to exact incremental deltas on affected lines (`10.2ms`), and fixed a `clear_iqc_po_ids` pool-credit bug caught by counterfactual-equality testing.
3. Added `ImmutableMemoryStore` + composite DB indexes + `SingleFlightCache` (LRU + disk + per-key lock) pre-warmed at startup, plus `GZipMiddleware`, `ETag`/`Cache-Control`, and list pagination.
4. Measured AFTER latencies: warm endpoints `10.8–38.1 ms` (budget `<300 ms`), cold dashboard/simulate `484–941 ms` (budget `<2 s`).
5. Verified with `pytest backend/tests/test_perf_and_counterfactual.py` (`3/3` passed) and full backend suite.

## Priority 1 — Correctness & Consistency
1. Added URL-synced `(as_of, plan, tab)` single source of truth (`useUrlState.ts`) so shareable deep links and refreshes stay aligned across all views.
2. Enforced consistent Indian currency formatting (`fmtInr`: `Cr` for `>= 1e7`, `L` below) and unified `statusMeta` with percentage badges (`Ready 100%` never paired with short reasons).
3. Fixed inbox reconciliation granularity to `(so_id, fg_code, rm_code)` matching the 518 unique `value_chain_inbox.csv` rows (`481 / 518` matched at `as_of=2026-12-15`, export date fixed in UI) and added scope labels + `"How is this calculated?"` popovers.
4. Verified Nov 1 / Dec 1 / Oct 5 views never leak future dates or show wrong month days in Drill-Down, and confirmed `month = days = orders = products` reconciliation across all 5 `(as_of, month)` pairs.
5. Passed `pytest backend/tests/test_correctness_p1.py` (`8/8`), full backend suite (`28/28`), and `npm test` (`4/4`).

## Priority 2 — Clarity (10-Second Test)
1. Replaced internal jargon (`Decision Layer`, `IQC`, `Monte Carlo`, `truck-correlated`, `Honest score`) with plain English (`What to chase first`, `quality check`, `Likely range`, `Score if deferred orders are counted`).
2. Focused Overview above the fold on headline sentence + 3 KPI cards + Top 3 chase actions with owners, plus daily chart with `Today` marker and Sunday markers.
3. Added Top-15 + collapsed `< 0.1 pt` minor actions and vendor/part grouping to Chase List, searchable PO/RM dropdowns + 3 presets + debounced auto-run + sticky before/after header to What-If.
4. Added one-click CSV and Print/PDF exports, global `SO / PO / part / vendor` jump search, and expandable reconciliation summary in Inbox.
5. Verified production Vite build (`tsc -b && vite build`) and Vitest unit/smoke suite (`4/4` passing).

## Priority 3 — Light/Dark Theme & Mobile Responsiveness
1. Implemented CSS variable design tokens for `light`, `dark`, and `system` themes applied pre-paint in `index.html` (`useTheme.ts`), keeping all cards, charts, status badges, and hero contrast compliant.
2. Verified WCAG AA contrast pairs programmatically in Vitest (`App.test.tsx`) and added keyboard focus rings, `aria-label`s, and `prefers-reduced-motion` support.
3. Built responsive mobile UI (`360–430 px`) with fixed bottom tab bar (`Overview`, `Chase`, `Inbox`, `More`), collapsible date/plan/search sheet, sticky drill-down breadcrumb, stacked cards, and inbox mobile detail sheet.
4. Verified all 7 tabs, zero console/HTTP errors, and zero horizontal overflow (`scrollWidth <= innerWidth`) across `390x844`, `768x1024`, `1366x768`, and `1920x1080` in both light and dark themes via `frontend/e2e/smoke.mjs`.
5. Saved responsive screenshot matrix to `docs/screens/` and updated the 5 submission screenshots in `submission_template/07_screenshots/` (`01`–`05`, covering light, dark, and `390x844` mobile).

## Priority 4 — Industry-Grade Production, Security, Observability & 100-User Load Test
1. Hardened `docker-compose.yml`, `backend/Dockerfile`, and `db/session.py` with PostgreSQL pooling (`pool_size=20, max_overflow=10`), pre-fork DB seeding/warmup, 4 Gunicorn/Uvicorn workers, `start_period: 45s` healthchecks, `.env.example`, and production nginx frontend.
2. Refactored HTTP routes to `async def` + pre-compressed `(raw, gzip)` `SingleFlightCache` hits and replaced `BaseHTTPMiddleware` with pure-ASGI `ObservabilityAndSecurityMiddleware` (`X-Request-ID`, security headers, CORS allowlist, `/metrics`, `/api/health` DB check, JSON logs).
3. Executed 100-VU concurrent load test (`scripts/load_test.py --users 100 --procs 4 --duration 20`) matching `scripts/locustfile.py`: `272.3 req/s` (`5,809` requests), `0.0%` errors, overall `14.0 ms` p50 / `101.4 ms` p95 (cached `dashboard` `105.5 ms` p95, `simulate` `91.0 ms` p95), documented honestly in `docs/LOAD_TEST.md`.
4. Added `.github/workflows/ci.yml`, `backend/pyproject.toml`, and `frontend/eslint.config.js` running `ruff`, `mypy`, `pytest --cov=app`, `eslint`, `tsc --noEmit`, `vitest`, `vite build`, `playwright`, and `docker compose config --quiet`.
5. Verified locally: `ruff` (0 errors), `eslint` (0 errors/0 warnings), `tsc --noEmit` (0 errors), `vitest` (`4/4`), and `pytest` (`28/28` passed, `92%` statement coverage).

## Priority 5 — Back-Test, Data Trust & Final Documentation
1. Verified Back-Test side-by-side view (`Nov 1 -> Nov 30` and `Dec 1 -> Dec 14`), `v0 / v1 / v2` out-of-sample calibration (`v2` Oct-fitted: Nov `47.6%` vs `54.0%`, Dec `33.3%` vs `32.6%`), calibration reliability chart, and plain-English failure analysis.
2. Verified Data Trust & Suppliers view with freshness strip, confidence badge link, all 13 data issues with 3 examples each, and supplier delay/pass-rate table with `Low data (<10)` flags.
3. Reconciled and updated `README.md`, `submission_template/00_SUBMISSION.txt`, `01_PARAMETERS.md`, `03_BACKTEST.md`, and `04_AI_USAGE.md` to reflect live measured metrics (`500` MC draws, `481/518` inbox match, `28` pytest @ `92%` cov, `100-VU` `272.3 RPS`).
4. Rebuilt clean `submission_template/08_code.zip` via `git archive` (zero `data/`, `.cache/`, `.db`, or `node_modules/`).
5. Executed final post-edit verification pass: `ruff`, `eslint`, `tsc --noEmit`, `vitest`, `vite build`, `pytest`, and Playwright smoke matrix across light, dark, and mobile.
