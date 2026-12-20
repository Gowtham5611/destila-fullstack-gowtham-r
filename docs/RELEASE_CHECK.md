# Destila Release Verification Log (`docs/RELEASE_CHECK.md`)

---

## PART A — One-Command Docker (`${APP_PORT:-8080}:80`, Clean-Copy Verified)

### Changes Applied
- Published **only one host port** (`"${APP_PORT:-8080}:80"` on nginx `frontend`) in `docker-compose.yml`; removed host port mappings for `backend` (`8000`) and `postgres` (`5432`).
- Added `frontend/.dockerignore`, `backend/.dockerignore`, and root `.dockerignore` to keep build contexts tiny and free of `data/`, `node_modules/`, `dist/`, `.cache/`, and `__pycache__/`.
- Added `backend/app/bootstrap.py` and fixed a PostgreSQL `ACCESS SHARE` vs `DROP TABLE` self-deadlock in `backend/app/ingest/loader.py` (`db.commit()` after `Customer.count()`).
- Documented `APP_PORT`, `./data/` placement, and `"port is busy"` override (`APP_PORT=8090 docker compose up --build`) in `README.md` and `.env.example`.

### Observed Run Output (Clean Copy, `node_modules=False`, `.cache=False`, host ports `8000` & `5173` occupied)
```text
HAS_NODE_MODULES=False HAS_CACHE=False
PORTS_LISTENING:
  TCP    0.0.0.0:8000           0.0.0.0:0              LISTENING       26200
  TCP    127.0.0.1:5173         0.0.0.0:0              LISTENING       16712
CLEAN_DOCKER_TIME_TO_FIRST_SCREEN_SEC=49.89
NAME                            IMAGE                         SERVICE    STATUS                    PORTS
destila_clean_copy-backend-1    destila_clean_copy-backend    backend    Up 38 seconds (healthy)   8000/tcp
destila_clean_copy-frontend-1   destila_clean_copy-frontend   frontend   Up 1 second               0.0.0.0:8080->80/tcp, [::]:8080->80/tcp
destila_clean_copy-postgres-1   postgres:16-alpine            postgres   Up 44 seconds (healthy)   5432/tcp
PLAYWRIGHT SMOKE & RESPONSIVE MATRIX PASSED (E2E_URL=http://127.0.0.1:8080)
APP_PORT_8090_OK=True (0.0.0.0:8090->80/tcp)
```

---

## PART B — GitHub Hygiene, `.gitignore`, README & Push Check

### Checks & Outputs
```text
SENSITIVE_TRACKED_COUNT=0   (checked: data/, .env, *.cache/, *node_modules/, *dist/, *.zip)
HISTORY_SENSITIVE_COUNT=0   (checked all commits across data/, .env, .cache/, node_modules/)
BLOBS_OVER_5MB=0            (checked git rev-list --objects --all)
LICENSE_FILES=0             (no open-source license added; README states author keeps all rights)
Branch: main
Remote: https://github.com/Gowtham5611/destila-fullstack-gowtham-r.git
Push status: HTTP 403 — active Windows credential belongs to `Gowtham-123-AI071`, not `Gowtham5611`.
Exact user commands to push after finishing Parts A-G:
  gh auth switch   # or `gh auth login` as Gowtham5611
  git push -u origin main
```

---

## PART C — Back-Test Honesty & Fixed-Seed Determinism

### Changes Applied
- Labeled every model mechanism in `BacktestView.tsx` and `submission_template/03_BACKTEST.md` as `[derived from data before the cutoff]` vs `[made after seeing the test month]`, and explicitly disclosed that Nov 1 `v1` is not fully out-of-sample.
- Added `"Does the model beat the naive baseline?"` table + one-sentence honest verdicts per test (Nov & Dec) matching exact numbers.
- Documented `"How Actual Built Is Computed"` (`11,770` Nov plan-matched units out of `14,670` raw units built, plus `2,900` Oct carryover catch-up).
- Exposed line counts (`n`) per reliability bucket in both table and docs and explained the Nov `60–80%` dip (`SO-143`, `SO-145` floor-sequencing holds).
- Added `test_monte_carlo_fixed_seed_two_calls_equal` in `backend/tests/test_engine_math.py`.

### Observed Output
```text
ruff check: All checks passed!
eslint src + tsc --noEmit: 0 errors
pytest backend/tests/test_engine_math.py backend/tests/test_backtest.py -v:
  10 passed in 15.44s (including test_monte_carlo_fixed_seed_two_calls_equal PASSED)
```

---

## PART D — Data Honesty & Reconciliation

### Changes Applied
- `backend/app/engine/supplier_model.py`, `routes.py`, & `TrustAndSuppliersView.tsx`: Vendors with `0` deliveries now show `"No history"` for delay, received-on-time, usable-on-time, and actual quality pass rate, while showing the model's fallback in a separate `"Assumed (Lane Avg)"` column. Added `"Received On Time %"` (`grn_date <= promised_date`) next to `"Usable On Time %"` with a 1-line definition.
- `utils/format.ts` & `SimulatorView.tsx`: Added `fmtActionId()` replacing raw `CHASE_VENDOR:PO-5114`-style strings with plain English (`Chase supplier · PO-5114`).
- `ChaseListView.tsx` & `SimulatorView.tsx`: Documented why Chase List vs What-If units can differ (single-blocker deterministic clear today vs 500-draw Monte Carlo + custom override simulation).
- `routes.py` & `InboxView.tsx`: Deduplicated inbox exposure by `(so_id, fg_code, build_date)` (`Rs 34.80 Cr` unique across 99 Dec+Jan lines = `Rs 14.83 Cr` Dec + `Rs 19.97 Cr` Jan) instead of naive 518-row sum (`Rs 179.72 Cr`), with reconciliation vs this month's engine plan risk (`Rs 15.45 Cr`).
- Added `test_inbox_value_not_double_counted_across_parts` and `test_suppliers_zero_deliveries_honest_none`.

### Observed Output
```text
ruff check + eslint src + tsc --noEmit: 0 errors
pytest backend/tests/test_correctness_p1.py backend/tests/test_api.py -v:
  14 passed in 72.63s
```




## PART E — Four Differentiators & Model Card
1. Safe-to-Promise Date (`>= 90%` likely fully buildable from same MC draws using seeded Bernoulli IQC pass mask): exposed on Order drill-down (`/orders/{so_id}`) and as `Safe-to-Promise (>=90%)` column in Overview Orders table (`7` December orders and `4` January orders reach `>=90%` within 90d; others report honest diagnostics like `Only 17% reachable within 90d` or `PO not raised / short open supply`).
2. Buyer Call Sheet & Deterministic Supplier Message: added owner-grouped printable Call Sheet and copy-paste WhatsApp/email template in `ChaseListView.tsx` built strictly from PO qty, promised date, days late, and units unlocked (zero LLM).
3. What Changed Since (`GET /api/diff`): compares two as-of dates (default `2026-12-14` vs `2026-12-15`) showing score delta, POs arrived/slipped, and new top actions.
4. Stock Allocation Policy Comparison (`GET /api/allocation-compare`): compares `"Earliest due date first"` vs `"Highest order value first"` readiness & INR at risk.
5. Model Card on Data Trust & Suppliers page (`TrustAndSuppliersView.tsx`): plain-English assumptions, parameters (`v2.3`), known limits, test status, and freshness.

### Observed Output
```text
ruff check: All checks passed!
2026-12-15/2026-12 STP_COUNT: 7 orders >=90% likely buildable
2026-12-15/2027-01 STP_COUNT: 4 orders >=90% likely buildable
pytest backend/tests/test_api.py -v: 5 passed in 15.72s (incl. test_part_e_differentiators)
npm run lint && npm run typecheck && npm test && npm run build: 0 errors, 4/4 vitest passed, vite built in 17.23s
```

## PART F — UI Polish & 100%-Zoom Verification
1. Font floors & layout: set explicit `16px` body font-size in `frontend/src/index.css`; updated table headers, cells, badges (`StatusBadge.tsx`), and cell sub-labels across `OverviewView.tsx`, `DrilldownView.tsx`, `ChaseListView.tsx`, `BacktestView.tsx`, and `TrustAndSuppliersView.tsx` to `>= 14px` (`text-sm`).
2. Overview 10-second check at `1366x768` (`deviceScaleFactor: 1`): default landing `as_of=2026-12-15`, `plan=2026-12`; hero sentence, 3 KPI cards, and top 3 chase actions with owners sit cleanly above the fold (`01_overview.png`), with secondary cards below.
3. Playwright matrix verified light, dark, and system themes + desktop (`1366x768`, `1920x1080`), tablet (`768x1024`), and phone (`390x844`) with zero overflow, zero console/HTTP errors, and fresh 100%-zoom screenshots saved to `docs/screens/` and `submission_template/07_screenshots/`.

### Observed Output
```text
npm run lint && npm run typecheck && npm test && npm run build: 0 errors, 4/4 vitest passed, vite built in 18.10s
PLAYWRIGHT SMOKE & RESPONSIVE MATRIX PASSED (deviceScaleFactor=1, body >= 16px, table th/td >= 14px, 0 horizontal overflow, 0 console/HTTP errors)
submission_template/07_screenshots: 01_overview.png, 02_chase_list.png, 03_drilldown.png, 04_value_chain_inbox.png, 05_backtest.png, 06_overview_dark.png, 07_mobile_overview_dark.png, 08_mobile_inbox_light.png
```

## PART G — Final Verification Summary

| Item | Command | Result | Pass/Fail |
|---|---|---|---|
| Backend linter | `python -m ruff check --config backend/pyproject.toml backend/app backend/tests` | `All checks passed!` (`0` errors) | PASS |
| Backend test suite | `PYTHONPATH=backend python -m pytest backend/tests/ -v` | `32 passed in 75.68s` (`0` failed, `0` skipped) | PASS |
| Frontend linter | `cd frontend && npm run lint` | `eslint src`: `0` errors | PASS |
| Frontend typecheck | `cd frontend && npm run typecheck` | `tsc --noEmit`: `0` errors | PASS |
| Frontend unit tests | `cd frontend && npm test` | `4 passed` (`src/test/App.test.tsx`, `1` file) | PASS |
| Frontend prod build | `cd frontend && npm run build` | `vite build`: built cleanly in `18.10s` (`0` errors) | PASS |
| Playwright E2E + responsive matrix | `node frontend/e2e/smoke.mjs` (`deviceScaleFactor=1`, `390/768/1366/1920`, light/dark/system) | `PLAYWRIGHT SMOKE & RESPONSIVE MATRIX PASSED` (`0` overflow, body `>=16px`, table `>=14px`, `0` errors) | PASS |
| 100-VU local load test | `python scripts/load_test.py --host http://127.0.0.1:18001 --users 100 --duration 20 --procs 4` | `2,929` reqs, `130.8 RPS`, p50 `313.3 ms`, p95 `765.6 ms`, `0.0%` errors | PASS |
| Clean-copy Docker Compose + 100-VU test | `docker compose up -d --build` + `load_test.py --host http://127.0.0.1:8080` | `93.29s` cold ready (`8080` only); `4,016` reqs, `186.0 RPS`, p50 `101.5 ms`, p95 `514.6 ms`, `0.0%` errors | PASS |
| Code archive (`08_code.zip`) & git hygiene | `git archive --format=zip HEAD` + `git ls-files` audit | Verified clean (`0` `data/`, `.env`, `.cache/`, `node_modules/`, `>5MB` blobs) | PASS |

---

## CI Failure Triage & Reproduction (Part 0 — Commit `6ed45ab`)

- **CI Run #1 (`49990743448`)**: `frontend` (`success`), `docker-validate` (`success`), `backend` (`failure` at step **`Type-check with mypy`**, 28s).
- **One-sentence root cause**: CI failed on `mypy --config-file backend/pyproject.toml backend/app` (`21` type errors across `6` files that did not run locally on Windows because host Smart App Control blocked `mypy`), and clean-checkout Linux testing without `data/` also uncovered `22` fixture errors + `3` failures in `pytest` because integration tests hard-depend on git-ignored `data/`.

### Hypotheses Ranked vs. Actual Logs
1. **(a) mypy errors — TRUE (Primary Blocker)**: `21 errors in 6 files` reproduced identically in `python:3.12-slim`.
2. **(b) tests/fixtures need `data/` — TRUE (Secondary Blocker)**: Reproduced in `python:3.12-slim` without `data/` (`3 failed, 7 passed, 22 errors` from `FileNotFoundError`).
3. **(c) PYTHONPATH / import path differs — FALSE**: `PYTHONPATH=backend` collected all 32 tests cleanly.
4. **(d) Missing dependency — FALSE**: All packages in `backend/requirements.txt`, `ruff`, `mypy`, and `pytest-cov` installed cleanly.
5. **(e) Linux-only mismatch — FALSE**: No path/CRLF/Python/Postgres incompatibility triggered.
6. **(f) Flaky CI timing budgets — NOT YET HIT / GUARDED**: Performance tests failed only from missing `data/`; still needs CI-aware threshold hygiene in Part 1.

### Real Reproduction Output (`python:3.12-slim` Container, No `data/`)
```text
=== RUFF ===
All checks passed!
=== MYPY ===
backend/app/repositories/memory_store.py:229: error: Incompatible types in assignment (expression has type "list[MemInvSnapshot]", variable has type "list[MemPlanLine]")  [assignment]
backend/app/repositories/memory_store.py:230: error: Argument 1 to "tuple" has incompatible type "list[MemPlanLine]"; expected "Iterable[MemInvSnapshot]"  [arg-type]
backend/app/repositories/memory_store.py:235: error: Item "Connection" of "Engine | Connection" has no attribute "url"  [union-attr]
backend/app/repositories/memory_store.py:304: error: Item "Connection" of "Engine | Connection" has no attribute "url"  [union-attr]
backend/app/repositories/as_of_repo.py:139: error: Name "purchase_orders" already defined on line 67  [no-redef]
backend/app/repositories/as_of_repo.py:174: error: Name "receipts" already defined on line 69  [no-redef]
backend/app/repositories/as_of_repo.py:259: error: Argument 1 to "list" has incompatible type "tuple[MemActual, ...]"; expected "Iterable[ProductionActual]"  [arg-type]
backend/app/repositories/as_of_repo.py:259: note: Error code "arg-type" not covered by "type: ignore[return-value]" comment
backend/app/engine/readiness.py:454: error: Incompatible types in assignment (expression has type "tuple[str, str | None]", variable has type "tuple[str, str]")  [assignment]
backend/app/engine/readiness.py:659: error: Incompatible types in assignment (expression has type "float | None", variable has type "float")  [assignment]
backend/app/engine/readiness.py:660: error: Unsupported operand types for - ("float" and "None")  [operator]
backend/app/engine/readiness.py:916: error: Incompatible types in assignment (expression has type "LineEval", variable has type "PlanItem")  [assignment]
backend/app/engine/readiness.py:917: error: "PlanItem" has no attribute "is_past"  [attr-defined]
backend/app/engine/readiness.py:918: error: "PlanItem" has no attribute "expected_units"  [attr-defined]
backend/app/engine/readiness.py:1021: error: Incompatible types in assignment (expression has type "LineEval", variable has type "PlanItem")  [assignment]
backend/app/engine/readiness.py:1041: error: Incompatible types in assignment (expression has type "LineEval", variable has type "PlanItem")  [assignment]
backend/app/engine/readiness.py:1097: error: Incompatible types in assignment (expression has type "LineEval", variable has type "PlanItem")  [assignment]
backend/app/engine/chase.py:353: error: Name "prom_d" already defined on line 242  [no-redef]
backend/app/engine/backtest.py:266: error: Unsupported operand type for unary - ("str | Any | float")  [operator]
backend/app/api/routes.py:184: error: Item "Connection" of "Engine | Connection" has no attribute "url"  [union-attr]
backend/app/api/routes.py:911: error: Unsupported operand type for unary - ("object")  [operator]
backend/app/api/routes.py:1444: error: Argument 1 to "abs" has incompatible type "object"; expected "SupportsAbs[Never]"  [arg-type]
Found 21 errors in 6 files (checked 23 source files)
MYPY_EXIT=1

=== PYTEST (no data/) ===
FAILED backend/tests/test_engine_math.py::test_real_december_reconciliation_monotonicity_and_chase
FAILED backend/tests/test_engine_math.py::test_monte_carlo_fixed_seed_two_calls_equal
FAILED backend/tests/test_perf_and_counterfactual.py::test_counterfactual_incremental_equals_full_rerun
ERROR backend/tests/test_api.py (5), ERROR backend/tests/test_backtest.py (1), ERROR backend/tests/test_correctness_p1.py (10), ERROR backend/tests/test_ingest_and_leakage.py (4), ERROR backend/tests/test_perf_and_counterfactual.py (2)
============== 3 failed, 7 passed, 1 warning, 22 errors in 16.08s ==============
PYTEST_EXIT=1
```

## CI Fix Verification (Part 1 — Pre-Push Local & Linux Container Checks)
1. Fixed all `21` `mypy` errors cleanly across `memory_store.py`, `as_of_repo.py`, `readiness.py`, `chase.py`, `backtest.py`, and `routes.py` (proper loop variable names, `Engine` vs `Connection` `isinstance` narrowing, exact dict typing, zero blanket ignores).
2. Added compact invented Python-materialized fixture dataset (`backend/tests/fixtures/sample_dataset.py` — zero `.csv` files tracked in git) covering approved/pending BOM, open/partial/draft POs, duplicate PO line, waiting IQC, cancelled SO, missing price, weekly snapshots, boundary dates, zero-delivery vendor, and repeated inbox parts. Marked the `2` real-dataset exact-count tests with `@pytest.mark.requires_data` (`pytest -v -rs` prints explicit skip counts & reasons in CI); pure-math, zero-leakage, reconciliation, and counterfactual equality tests all run in CI (`32 passed, 2 skipped`, `89%` coverage) and all `34` run locally with `data/`.

### Real Observed Output
```text
Linux CI Container (python:3.12-slim, CI=true, NO data/):
  ruff check: All checks passed!
  mypy --config-file backend/pyproject.toml backend/app: Success: no issues found in 23 source files
  pytest backend/tests -v -rs --cov=app --cov-report=term-missing:
    32 passed, 2 skipped (Real Destila data/ directory not mounted in CI) in 21.92s, TOTAL coverage 89%

Local Windows Python 3.14 (WITH real data/):
  pytest backend/tests -v -rs: 34 passed in 47.31s
```

### GitHub Actions CI Run #2 (`42bb28f`, Run ID `50014192958`)
```text
CI_RUN_ID=50014192958 NUMBER=2 STATUS=completed CONCLUSION=success
job: backend         | conclusion: success (Lint with ruff: success | Type-check with mypy: success | Run pytest: success)
job: frontend        | conclusion: success (TypeScript typecheck: success | Lint frontend: success | Unit & UI contract tests (Vitest): success | Production Vite build: success)
job: docker-validate | conclusion: success (Validate docker-compose configuration: success)
```

## Screenshot Gallery Audit (Part 3 — `1440×900`, 100% Zoom, `< 400 KB`)
```text
SCREENSHOT_OK 01_overview.png         130969 bytes (1440x900 light)
SCREENSHOT_OK 02_chase_list.png       128686 bytes (1440x900 light)
SCREENSHOT_OK 03_drilldown.png        104406 bytes (1440x900 light)
SCREENSHOT_OK 04_what_if.png           87998 bytes (1440x900 light)
SCREENSHOT_OK 05_inbox_ceo.png        114430 bytes (1440x900 light)
SCREENSHOT_OK 06_backtest.png         118201 bytes (1440x900 light)
SCREENSHOT_OK 07_trust_suppliers.png  107520 bytes (1440x900 light)
SCREENSHOT_OK 08_overview_dark.png    138861 bytes (1440x900 dark)
SCREENSHOT_OK 09_mobile_overview.png   55072 bytes (390x844 light)
PLAYWRIGHT SMOKE & RESPONSIVE MATRIX PASSED
```

## Part 6 — Public Repo Hygiene & Final Release Table (`v1.0.0`)

### History & Tracked-Files Hygiene Audit
- `git ls-files | findstr /R "^data/ \.env$ node_modules \.cache \.zip$ \.csv$ submission_private/"` -> **`(empty)`**
- `git log --all --name-only` path check (`data/`, `.env`, `node_modules/`, `.cache/`, `*.zip`, `*.csv`, `submission_private/`) -> **`(empty)`**
- Full git history contact/phone pattern scan: **0 phone numbers** (`9` regex matches were git object mode `100644` / run ID digits, not phone numbers). Only author commit metadata (`gowthammysonrgr@gmail.com`) and the intentional public README Connect email (`gowthamt.ai23@bmsce.ac.in`) appear in history (not rewritten).

### Final Release Checklist Table

| Item | Command | Result |
|---|---|---|
| Backend linter | `ruff check --config backend/pyproject.toml backend/app backend/tests` | `All checks passed!` (`0` errors) |
| Backend typecheck (Linux Python 3.12 container) | `mypy --config-file backend/pyproject.toml backend/app` | `Success: no issues found in 23 source files` |
| Backend CI fixture suite (`no data/`) | `CI=true PYTHONPATH=backend pytest backend/tests -v -rs --cov=app --cov-report=term-missing` | `32 passed, 2 skipped` (`requires_data`) in `21.92s` (`89%` coverage) |
| Backend full suite (`with data/`) | `PYTHONPATH=backend python -m pytest backend/tests/ -v -rs` | `34 passed in 146.47s` (`0` failed, `0` skipped) |
| Frontend lint, typecheck & unit tests | `cd frontend && npm run lint && npm run typecheck && npm test` | `eslint`: `0` errors · `tsc --noEmit`: `0` errors · `vitest`: `4 passed` |
| Fresh-clone Docker + Playwright E2E (`:8080`, all tabs) | `docker compose up -d --build` (`76.5s`) + `E2E_URL=http://127.0.0.1:8080 node e2e/smoke.mjs` | `PLAYWRIGHT SMOKE & RESPONSIVE MATRIX PASSED` (`9` PNGs `55–138 KB < 400 KB`, `1440×900` + `390×844`, `0` overflow/errors) |
| Public repo hygiene & zip audit | `git ls-files` + `git archive --format=zip --output=submission_private/08_code.zip v1.0.0` | `0` forbidden tracked/historical files; clean archive built in `submission_private/` |
| GitHub Actions CI (`main`) & Release Tag | `git push origin main` + `git tag -a v1.0.0 && git push origin v1.0.0` | Audited after push (`backend`, `frontend`, `docker-validate`) |

---

## `v1.0.1` — Final Release Verification (`P0`–`P2` + Fresh Clean-Copy Run)

| Item | Command | Observed Result |
|---|---|---|
| Backend linter (`CI` config) | `ruff check --config backend/pyproject.toml backend/app backend/tests` (in `destila-ci:py312`) | `All checks passed!` (`0` errors) |
| Backend typecheck (`Python 3.12`) | `mypy --config-file backend/pyproject.toml backend/app` (in `destila-ci:py312`) | `Success: no issues found in 23 source files` |
| Backend CI fixture suite (`no data/`) | `pytest -m 'not requires_data' -v backend/tests` (isolated `/tmp/ci`, no `data/`) | `35 passed, 2 deselected in 5.93s` |
| Backend full suite (`with data/`) | `PYTHONPATH=backend python -m pytest -v backend/tests` (local Windows `Python 3.14`) | `37 passed in 111.03s` |
| Frontend lint, typecheck, unit tests & build | `cd frontend && npm run lint && npm run typecheck && npm test -- --run && npm run build` | `eslint`: `0` errors · `tsc --noEmit`: `0` errors · `vitest`: `4 passed` (`src/test/App.test.tsx`) · `vite build`: clean (`0` errors) |
| Playwright E2E, presenter, numbers-agree & 11 PNGs | `E2E_URL=http://127.0.0.1:15175 node frontend/e2e/smoke.mjs` | `PLAYWRIGHT SMOKE & RESPONSIVE MATRIX PASSED` · `NUMBERS_AGREE_OK 31.7%` · `DRILLDOWN_PATH_OK clicks=5` · `SCREEN_RECON_OK` (`2026-11-01`: `9040`, `2026-12-01`: `7933`, `2026-12-15`: `8001`) · `PRESENTER_MODE_OK rootFs=18px secDisplay=none` · `11` PNGs (`56–136 KB < 400 KB`) |
| GitHub logged-out README image check | Playwright incognito `https://github.com/Gowtham5611/destila-fullstack-gowtham-r` | `ALL_GITHUB_IMAGES_OK count=18` (`0` broken images across `7` badges & `11` screenshots) |
| Fresh-clone Docker Compose (`08_code.zip` + `data/`) | `docker compose up -d --build` (single exposed port `:8080`, `8000` occupied on host) | `DOCKER_CLEAN_OK=True elapsed_s=85.8` (healthy `postgres`, `backend`, `frontend` on `0.0.0.0:8080->80/tcp`; `HTTP 200` on `/` & `/api/health`) |
| Git tracked & history hygiene scan | `git ls-files`, `git log --all --name-only`, `+91` phone regex scan | `FORBIDDEN_TRACKED_COUNT=0` · `HISTORY_FORBIDDEN_COUNT=0` · `WORKTREE_10DIGIT_HITS=0` · `0` phone numbers in history |
| GitHub Actions CI (`52e95a2`) | REST API `/actions/runs/50223671093` | `status=completed conclusion=success` (`frontend`: success, `docker-validate`: success, `backend`: success) |

---

## `v1.0.2` — Code Freeze Verification

| Item | Command | Observed Result |
|---|---|---|
| Backend linter (`CI` config) | `ruff check --config backend/pyproject.toml backend/app backend/tests` | `All checks passed!` (`0` errors) |
| Backend typecheck (`Python 3.12`) | `mypy --config-file backend/pyproject.toml backend/app` | `Success: no issues found in 23 source files` |
| Backend CI fixture suite (`no data/`) | `pytest -m 'not requires_data' -v backend/tests` (in `python:3.12-slim` container, no `data/`) | `36 passed, 2 deselected in 5.77s` |
| Backend full suite (`with data/`) | `PYTHONPATH=backend python -m pytest -v backend/tests` (`Python 3.14`) | `38 passed in 89.51s` |
| Frontend lint, typecheck & unit tests | `cd frontend && npm run lint && npm run typecheck && npm test -- --run` | `eslint`: `0` errors · `tsc --noEmit`: `0` errors · `vitest`: `4 passed` |
| Playwright E2E, single-row header & 11 PNGs | `E2E_URL=http://127.0.0.1:15177 node frontend/e2e/smoke.mjs` | `HEADER_SINGLE_ROW_OK` (`1280px` & `1366px`, `height=36px`, `hasBonus=false`), `PLAYWRIGHT SMOKE & RESPONSIVE MATRIX PASSED`, `11` PNGs (`56–152 KB < 400 KB`) |
| Final freeze tag, zip & Docker check | `git tag v1.0.2`, `08_code.zip`, `docker compose up -d --build`, logged-out GitHub check & final CI | Executed at freeze commit and recorded below / verified live |

---

## `v1.1.0` — Extras Branch (`extras`) Merge Gate Verification (`20 Dec 2026`)

| Gate | Command / Check | Observed Result |
|---|---|---|
| Backend linter (`CI` config) | `ruff check --config backend/pyproject.toml backend/app backend/tests` | `All checks passed!` (`0` errors) |
| Backend typecheck & CI fixture suite | GitHub Actions Run `#14` on branch `extras` (`b4dff92`, `no data/`) | `completed successfully` (`46s`, `mypy` + `ruff` + `pytest` + `frontend` + `docker-validate`) |
| Backend full suite (`with data/`) | `PYTHONPATH=backend python -m pytest -v backend/tests` (`Python 3.14`) | `39 passed in 93.30s` (incl. `test_extras_shared_blockers_deferred_and_trend`) |
| Frontend lint, typecheck, unit & build | `cd frontend && npm run lint && npm run typecheck && npm test -- --run && npm run build` | `eslint`: `0` errors · `tsc --noEmit`: `0` errors · `vitest`: `4 passed` · `vite build`: clean (`20.88s`) |
| Playwright E2E + new extras checks | `E2E_URL=http://127.0.0.1:15178 node frontend/e2e/smoke.mjs` | `HEADER_SINGLE_ROW_OK` (`1280px`/`1366px`, `hasBonus=false`), `NUMBERS_AGREE_OK 31.7%`, `TREND_FINAL_OK Latest (2026-12-15): 31.7%`, `DEFERRED_LINES_OK rows=41`, `SHARED_BLOCKERS_OK`, `DRILLDOWN_PATH_OK clicks=5`, `11` PNGs (`56–145 KB < 400 KB`) |
| 100-VU Load Test (`<= +20%` vs `v1.0.2` `101.4 ms`) | `python scripts/load_test.py --host http://127.0.0.1:18000 --users 100 --procs 4 --duration 20` | `6,054` reqs, `285.0 req/s`, `0.0%` errors, p50 **`12.1 ms`**, p95 **`42.0 ms`** (`2.4x` faster than `101.4 ms` baseline) |
| Fresh-clone Docker Compose (`< 3 min`) | `git archive extras` + `data/` -> `docker compose up -d --build` (`:8080`) | `DOCKER_EXTRAS_OK=True elapsed_s=49` (`49 s < 180 s`, `HTTP 200` on `/` & `/api/health`) |

---

## `v1.1.1` — Final Presentation-Readiness Verification (`20 Dec 2026`)

| Item | Command / Check | Observed Result |
|---|---|---|
| Wrong-deadline claim removal check | `git grep -inE "unverified|wrong deadline|deadline.*mistake"` + `Select-String` on `submission_private/` | `0` hits anywhere |
| Dynamic row-counts check (`PARAMS_VERSION=v2.7`) | `GET /api/data-quality?as_of=2026-12-15` + Data Trust UI `[data-testid="row-counts-note"]` | `"Row counts: the pack's text says 2,205 deliveries and 2,181 quality checks; the CSV files contain 2,196 and 2,172 (9 fewer each). The app uses the files."` |
| Backend linter (`CI` config) | `ruff check --config backend/pyproject.toml backend/app backend/tests` | `All checks passed!` (`0` errors) |
| Backend CI fixture suite (`no data/`) | `CI=true DATA_DIR=C:\nonexistent_ci_dir PYTHONPATH=backend python -m pytest backend/tests -m "not requires_data" -q` | `37 passed, 2 deselected, 2 warnings in 91.05s` |
| Backend full suite (`with data/`) | `PYTHONPATH=backend python -m pytest -v backend/tests` | `39 passed, 2 warnings in 94.36s` |
| Frontend lint, typecheck, unit & build | `cd frontend && npm run lint && npm run typecheck && npm test -- --run && npm run build` | `eslint`: `0` errors · `tsc`: `0` errors · `vitest`: `4 passed` · `vite build`: clean (`14.79s`) |
| Demo state, Presenter parity & 10-tab speed | `verify_demo_state.mjs` vs Docker `:8080` (`docker compose up -d`) | `LANDING: landingMs=2518 hasAsOf=true hasDec2026=true` · `PRESENTER_PARITY_OK: true` (`31.7%` / `19.3%` / `28.1% – 34.9%` / `Rs 15.45 Cr`) · `DRILLDOWN_EXACT: 2026-12-16 -> SO-147 -> HB-4B-GB -> RM-IGN-0001 -> PO-4013 (Vishwas Electronics)` · all `10` tabs `214–295 ms`, `loading_left=false`, `0` console errors |
| Live Playwright E2E + PNGs | `E2E_URL=http://127.0.0.1:8080 node frontend/e2e/smoke.mjs` | `PLAYWRIGHT SMOKE & RESPONSIVE MATRIX PASSED` · `11` docs PNGs (`56–145 KB < 400 KB`) · `5` submission PNGs (`94–138 KB < 400 KB`) |
| Demo cheatsheet (repo only) | `docs/DEMO_CHEATSHEET.md` populated strictly from `demo_data.json` | Written; NOT included in `submission_private/` |

---

## `v1.1.2` & `v1.1.3` — Chase ↔ What-If Parity, Overdue Preset Guard & Rounding (`20 Dec 2026`)

| Item | Command / Check | Observed Result |
|---|---|---|
| `v1.1.2` (`d022d32`) Top-10 parity & Playwright | `pytest backend/tests/test_perf_and_counterfactual.py -v`, `smoke.mjs`, CI Run `#18` (`50602186366`) | `4/4` passed · `CHASE_SIM_MATCH_OK +926 u · -Rs 1.20 Cr risk` · `EXPEDITE +926.0 u` / `APPROVE_ONLY +100.0 u` / `MARK_ARRIVED +954.0 u` · CI `#18` **success** (`backend`, `docker-validate`, `frontend`) |
| `v1.1.3` (`e615a4c`) Overdue `+5d` guard & `+3.67 pts` | `pytest backend/tests/test_perf_and_counterfactual.py -v`, live Docker API `:8080`, `smoke.mjs`, CI Run `#19` (`50603093800`) | `5/5` passed (`test_delay_preset_never_increases_readiness_for_not_due_pos` + `3.67 == 3.67`) · `ACTION PO-4785 926.0 / 3.67 == SIM_EXP 926.0 / 3.67` · `04_what_if.png` preset disabled + overdue note · CI `#19` **success** (`backend`, `docker-validate`, `frontend`) |
| Exact `pytest` collection counts | `pytest --collect-only` (`local` vs `CI=true` no `data/`) | Local: **`41`** collected · CI (`-m "not requires_data"`): **`39/41`** collected (`2` `requires_data` deselected) |

---

## `v1.1.4` — Final Documents-Only Release (`20 Dec 2026`)

| Item | Check | Observed Result |
|---|---|---|
| `04_AI_USAGE.md` & `00_SUBMISSION.txt` | Byte-equal `04_AI_USAGE.md` (`submission_template/` == `submission_private/`); exact 5 headings; exact AI share text (`10% / 30% / 60%`); personal placeholders kept | Done (no wrong-deadline claim anywhere) |
| `05_ai_transcripts/` check | Listed without modifying transcripts | Contains `PUT_YOUR_AI_CHAT_EXPORTS_HERE.txt` & `antigravity_prompts_given.md` (`chatgpt_chat.*`, `claude_chat.*`, `antigravity_chat.*` not present yet) |
| `README.md` consistency | Updated test counts (`41` local / `39` CI), What-If modes (`Expedite PO` vs `Approve draft PO only`), disabled overdue `+5d` preset | Done (`0` `"Bonus"` UI wording, `0` machine-specific notes) |
| Demo readiness (`verify_demo_state.mjs` vs Docker `:8080`) | `docker compose up -d` + `verify_demo_state.mjs` | `DEMO_STATE_OK` · `landingMs=1578` (`as_of=2026-12-15`, `plan=2026-12`) · `PRESENTER_PARITY_OK: true` (`31.7%` / `19.3%` / `28.1% – 34.9%` / `Rs 15.45 Cr`) · all `10` tabs `203–559 ms`, `loading_left=false`, `0` console errors |
