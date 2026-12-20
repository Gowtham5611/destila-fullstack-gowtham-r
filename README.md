# Destila Factory Readiness Intelligence

**An explainable, zero-leakage manufacturing readiness score engine that answers every morning how much of the factory's monthly plan can truly be built on time—and exactly which blocker to chase first, with its owner.**

[![Destila CI Quality Gates](https://github.com/Gowtham5611/destila-fullstack-gowtham-r/actions/workflows/ci.yml/badge.svg)](https://github.com/Gowtham5611/destila-fullstack-gowtham-r/actions/workflows/ci.yml)
![Python 3.12](https://img.shields.io/badge/Python-3.12-3776AB?logo=python&logoColor=white)
![FastAPI](https://img.shields.io/badge/FastAPI-0.141-009688?logo=fastapi&logoColor=white)
![React](https://img.shields.io/badge/React-18-61DAFB?logo=react&logoColor=black)
![TypeScript](https://img.shields.io/badge/TypeScript-5-3178C6?logo=typescript&logoColor=white)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-16-4169E1?logo=postgresql&logoColor=white)
![Docker](https://img.shields.io/badge/Docker-Compose-2496ED?logo=docker&logoColor=white)

> **Rights Notice:** No open-source license is granted. This repository is shared solely for Destila's Full Stack Engineer technical assessment.

---

## Try It (`docker compose up --build`)

> **Important:** The factory dataset (`data/`) is **not** committed to this public repository (`.gitignore` excludes `data/`, `.env`, caches, `node_modules/`, and `*.zip`). Place the provided dataset in the repo root before booting Docker:
>
> - `./data/tables/*.csv` (14 ERP tables)
> - `./data/bonus/value_chain_inbox.csv` (518 open alert rows)

```bash
# Default host port is 8080 (nginx serves static React UI + proxies /api to backend)
docker compose up --build

# If port 8080 is already occupied on your machine:
APP_PORT=8090 docker compose up --build
```

Open **http://localhost:8080** (or `http://localhost:8090`). Backend (`8000`) and PostgreSQL (`5432`) stay private on Docker's internal network.

---

## Screenshots

<p align="center">
  <img src="docs/screens/01_overview.png" width="100%" alt="Destila Overview dashboard showing headline readiness score, three KPI cards, and top three chase actions at 1440x900 light theme" />
</p>

<table>
  <tr>
    <td width="50%">
      <img src="docs/screens/02_chase_list.png" width="100%" alt="What to chase first prioritized table with unlocked units, INR value, owners, and buyer call sheet controls" />
      <p align="center"><sub><b>Chase list</b> — Shared blockers (top 5 parts &amp; vendors), confidence badges &amp; call sheets</sub></p>
    </td>
    <td width="50%">
      <img src="docs/screens/03_drilldown.png" width="100%" alt="Hierarchical drill-down across month, build day, sales order, finished good, raw material, PO, and supplier" />
      <p align="center"><sub><b>Drill-down</b> — One-click Month &rsaquo; Day &rsaquo; Order &rsaquo; Product &rsaquo; Part &rsaquo; PO &rsaquo; Supplier</sub></p>
    </td>
  </tr>
  <tr>
    <td width="50%">
      <img src="docs/screens/04_what_if.png" width="100%" alt="What-If simulator with before vs after KPI strip, searchable PO controls, and preset scenarios" />
      <p align="center"><sub><b>What-If simulator</b> — Auto-running scenarios &amp; sticky before/after readiness delta</sub></p>
    </td>
    <td width="50%">
      <img src="docs/screens/05_inbox_ceo.png" width="100%" alt="Value Chain Inbox CEO view showing deduplicated customer and owner risk breakdown alongside collapsible problem tree" />
      <p align="center"><sub><b>Value Chain Inbox (CEO view)</b> — Customer &rsaquo; SO &rsaquo; FG &rsaquo; RM &rsaquo; stage tree &amp; deduplicated exposure</sub></p>
    </td>
  </tr>
  <tr>
    <td width="50%">
      <img src="docs/screens/06_backtest.png" width="100%" alt="Back-Test view comparing November 1 and December 1 out-of-sample accuracy against naive baseline" />
      <p align="center"><sub><b>Back-test</b> — Nov 1 &amp; Dec 1 baseline vs risk model vs out-of-sample calibrated model</sub></p>
    </td>
    <td width="50%">
      <img src="docs/screens/07_trust_suppliers.png" width="100%" alt="Data Trust Center and Suppliers page showing audited anomalies, Model Card, and vendor delay statistics" />
      <p align="center"><sub><b>Data Trust &amp; suppliers</b> — Audited anomalies, Model Card &amp; zero-history vendor flags</sub></p>
    </td>
  </tr>
  <tr>
    <td width="50%">
      <img src="docs/screens/08_start_now.png" width="100%" alt="January Start-Now procurement view ranking parts requiring immediate PO placement or approval" />
      <p align="center"><sub><b>January start-now</b> — Overdue PO placements &amp; approvals ranked by value at risk</sub></p>
    </td>
    <td width="50%">
      <img src="docs/screens/09_morning_brief.png" width="100%" alt="Print-ready Morning Brief one-pager answering both CEO questions with top actions and at-risk customers" />
      <p align="center"><sub><b>Morning brief</b> — Both CEO questions, safe-to-promise orders &amp; top actions on one page</sub></p>
    </td>
  </tr>
  <tr>
    <td width="50%">
      <img src="docs/screens/10_overview_dark.png" width="100%" alt="Destila Overview dashboard rendered in WCAG AA dark theme at 1440x900" />
      <p align="center"><sub><b>Overview (dark mode)</b> — Tokenized CSS light/dark/system theme with zero flash</sub></p>
    </td>
    <td width="50%" align="center">
      <img src="docs/screens/11_mobile_overview.png" width="50%" alt="Mobile responsive overview screen at 390x844 showing stacked KPI cards and bottom navigation bar" />
      <p align="center"><sub><b>Mobile (390&times;844)</b> — Stacked KPI cards &amp; sticky bottom tab navigation</sub></p>
    </td>
  </tr>
</table>

---

## Architecture & How a Score Is Computed

Full system details and verified module names live in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

```mermaid
flowchart LR
  CSV["data/ CSVs<br/>(not in git)"] --> INGEST["ingest/loader.py<br/>Load & validate"]
  INGEST --> PG["PostgreSQL +<br/>repositories/memory_store.py"]
  PG --> REPO["repositories/as_of_repo.py<br/>(no data after as_of)"]
  REPO --> SUP["engine/supplier_model.py"]
  REPO --> RDY["engine/readiness.py<br/>(Monte Carlo)"]
  REPO --> CHASE["engine/chase.py"]
  REPO --> BT["engine/backtest.py<br/>(v0 / v1 / v2)"]
  REPO --> INB["engine/inbox_reconcile.py"]
  SUP & RDY & CHASE & BT & INB --> API["api/routes.py + cache.py<br/>(FastAPI + SingleFlightCache)"]
  API --> NGINX["nginx<br/>(APP_PORT)"]
  NGINX --> UI["frontend/src/<br/>React + TypeScript"]
```

**How a score is computed (5 lines):**
1. **Strict `as_of` cutoff**: `AsOfRepository` blocks all orders, approvals, receipts, quality checks, and builds dated `>= as_of`, using only snapshots `<= as_of`.
2. **Actuals vs. deterministic allocation**: Past plan lines use completed builds (`< as_of`); future lines draw reserved `(rm, so)` stock first, then allocate shared free stock deterministically by due date without double counting (`Pending` BOMs hard-block at `0`).
3. **Empirical supplier risk**: Open PO supply and waiting-IQC receipts are weighted by vendor/lane empirical delay CDFs conditioned on PO age/stage and shrunk Beta quality pass rates (`v2` calibrated strictly on prior completed months).
4. **Bottleneck math & truck correlation**: Line output equals `min_i floor(available_i / per_unit_i)`; 500 seeded Monte Carlo trials draw one shared arrival delay per PO (`P10–P90` range + `>=90%` Safe-to-Promise dates).
5. **Exact reconciliation & counterfactuals**: Month totals equal sums of Days, Orders, and Products (`Unknown` where price or stock is missing), and every chase action re-evaluates affected lines to report unlocked units, INR value, and owner.

---

## Tech Stack

| Layer | Technology | Implementation |
|---|---|---|
| **Backend API** | Python 3.12, FastAPI, Gunicorn + Uvicorn | Async pre-gzipped routes, Pydantic v2 schemas, `SingleFlightCache`, structured JSON logs, `/metrics` |
| **Score Engine** | Pure Python + NumPy + Pandas | Zero DB/file I/O inside `backend/app/engine/`, vectorized 500-trial MC, incremental counterfactuals |
| **Database** | PostgreSQL 16 + SQLAlchemy 2.0 (SQLite in unit tests) | Indexed relational tables, startup CSV bootstrap & pre-warmed memory store |
| **Frontend UI** | React 18, TypeScript, Tailwind CSS, Recharts, TanStack Query | Shareable `?as_of=&plan=&tab=` URL state, lazy tab chunks, WCAG AA light/dark/system themes |
| **Infra & QA** | Docker Compose, Nginx, Pytest, Ruff, Mypy, ESLint, Vitest, Playwright | Single exposed port (`APP_PORT`), GitHub Actions CI with invented fixture suite |

---

## 2-Minute Evaluator Path

1. **Overview (`?as_of=2026-12-15&plan=2026-12`)**: Read the top headline sentence, 3 KPI cards (`Can build today`, `Expected by build date`, `Likely range`), and top 3 chase actions with owners—then scroll below for `Plan Integrity` (with expandable **Deferred-lines list**), **How this month's score moved** (Monday readiness trend), `Daily Plan Spread`, `What Changed Since`, and `Allocation Policy Comparison`.
2. **Drill-Down**: Click any Order (`SO-147`) or Product (`CH-60-BB`) to step cleanly across **Month &rsaquo; Day &rsaquo; Order &rsaquo; Product &rsaquo; Parts &rsaquo; PO &rsaquo; Supplier**, verifying the `Safe-to-Promise (>=90%)` pill and one-sentence `Why` explanation per line.
3. **What to Chase First**: Switch to **What to Chase**, toggle `Group by vendor` / `Buyer call sheet`, click `Msg` or `Copy` for a supplier follow-up template, and click `Simulate` on rank `#1` (`Approve PO-4785`).
4. **What-If Simulator**: Inspect the sticky before/after KPI strip. Clicking **Simulate** on a chase row runs **Expedite PO** (arrives on time at the supplier's quality pass rate, matching What to Chase — e.g. `PO-4785` = `+926 u` / `+3.67 pts`). **Approve draft PO only** keeps supplier delay risk (`+100 u` / `+0.39 pts`). **Supplier delivers 5 days late** applies only to not-yet-overdue POs (disabled with an explanation on overdue POs). Zero-override simulations match baseline identically.
5. **Value Chain Inbox**: Compare `CEO View` (customer & owner exposure deduplicated by order-product-date: `Rs 34.80 Cr` vs naive `Rs 179.72 Cr` across 518 alerts) with `My Work (Buyer)` stage counts and CSV export.
6. **Back-Test & Data Trust**: Compare `Nov 1` and `Dec 1` runs (`v0` vs `v1` vs out-of-sample `v2`) alongside the **Data Trust Center**, **Model Card**, and **Suppliers** (`No history` vs `Assumed (Lane Avg)`).

---

## Requirements to Evidence Map

| Requirement (`00_START_HERE_Requirements.html`) | Delivered Screen / Endpoint / Code / Test |
|---|---|
| Score per month, day, order, product | `OverviewView.tsx`, `/api/dashboard`, `/api/readiness`, `readiness.py` |
| Time travel (`as_of` any date, zero leakage) | Header `AS OF` picker, `AsOfRepository`, `test_strict_as_of_leakage_real_data` |
| Explainable parts (BOM, stock, PO, IQC) | `DrilldownView.tsx` part table, `eval_line` bottleneck reasons, `test_engine_math.py` |
| Ranked chase list with owners & shared blockers | `ChaseListView.tsx`, `/api/actions`, `chase.py`, `test_counterfactual_incremental_equals_full_rerun`, `test_extras_shared_blockers_deferred_and_trend` |
| What-If simulator (noop = baseline) | `SimulatorView.tsx`, `POST /api/simulate`, `test_simulate_noop_and_action_boost` |
| Breadcrumb drill-down (`<= 1` click/step) | `DrilldownView.tsx`, `/orders/{id}`, `/products/{code}`, `/materials/{code}`, `/purchase-orders/{id}` |
| Back-test (`1 Nov` & `1 Dec`, baselines) | `BacktestView.tsx`, `GET /api/backtest`, `backtest.py`, `submission_template/03_BACKTEST.md` |
| 10-second clarity & light/dark/mobile UI | `OverviewView.tsx` (16px body / 14px tables), `e2e/smoke.mjs` across 390–1920px |
| Numbers agree (`month = days = orders = products`) | Single rollup `_aggregate_totals`, enforced by `test_reconciliation_across_all_ui_dates` |
| One-command startup (`docker compose up`) | `docker-compose.yml` (`bootstrap.py` -> Gunicorn -> Nginx on single `APP_PORT`) |
| Comprehensive automated tests | `backend/tests/*` (`41` local / `39` CI fixture tests), `frontend/src/test/App.test.tsx`, `e2e/smoke.mjs` |
| Value Chain Inbox | `InboxView.tsx`, `GET /api/inbox`, `inbox_reconcile.py`, `test_inbox_value_not_double_counted_across_parts` |
| Data problems surfaced (`Unknown` not `0`) | `TrustAndSuppliersView.tsx`, `GET /api/data-quality`, `loader.py`, `submission_template/02_DATA_NOTES.md` |

---

## Testing & Verification

```bash
# Backend checks (run locally with real data/ or in CI on invented tests/fixtures/)
ruff check --config backend/pyproject.toml backend/app backend/tests
mypy --config-file backend/pyproject.toml backend/app
PYTHONPATH=backend pytest backend/tests -v -rs --cov=app --cov-report=term-missing

# Frontend checks
cd frontend && npm run lint && npm run typecheck && npm test && npm run build

# Concurrent 100-VU load benchmark (scripts/load_test.py matches scripts/locustfile.py mix)
python scripts/load_test.py --host http://127.0.0.1:8080 --users 100 --procs 4 --duration 20
```

---

## Measured Results

All numbers below are directly measured and recorded in [docs/RELEASE_CHECK.md](docs/RELEASE_CHECK.md), [docs/LOAD_TEST.md](docs/LOAD_TEST.md), and [submission_template/03_BACKTEST.md](submission_template/03_BACKTEST.md):

| Check | Measured Output |
|---|---|
| **Backend CI & Local Suite** | `ruff`: 0 errors · `mypy`: 0 issues in 23 files · Linux CI Run `#19` (`no data/`, `v1.1.3`): **39/41 collected (2 `requires_data` deselected), green** · Local (`with data/`): **41 collected** (`test_perf_and_counterfactual.py`: `5/5` passed in `v1.1.3`) |
| **Frontend & E2E Matrix** | `eslint`: 0 errors · `tsc --noEmit`: 0 errors · `vitest`: **4/4 passed** · Playwright (`390×844`, `768×1024`, `1366×768`, `1440×900`, `1920×1080`, light/dark/system, 5-click drilldown, 4-screen number agreement, 3-date screen reconciliation) |
| **December Live Headline (`2026-12-15`)** | `Can build today`: **19.3%** (`4,877 / 25,250` u) · `Expected`: **31.7%** (`8,001 / 25,250` u, range **28.1%–34.9%**) · Dec plan at risk: **Rs 15.45 Cr** (`+800 u` Unknown price) |
| **Back-Test (`2026-11-01` Nov Final)** | `v0` baseline: `55.06%` vs `53.99%` actual (`+1.07 pts` bias, Line MAE `41.70`) · `v1` (*not fully OOS*): `41.47%` (`-12.52 pts`, Line MAE `33.37`) · `v2` (Oct-calibrated OOS): `47.60%` (`-6.39 pts`, Day MAE **`18.80`** vs `20.54`, Prod MAE **`23.43`** vs `33.62`) |
| **Back-Test (`2026-12-01` Dec 1–14)** | `v0` baseline: `57.84%` vs `32.58%` actual (`+25.26 pts`, Day MAE `25.19`) · `v1`: `29.25%` (Line MAE **`16.20`**, Day MAE **`6.45`**) · `v2` (Oct+Nov OOS): `33.27%` (**`+0.69 pts`** bias, Line MAE `18.63`) |
| **100-VU Concurrent Load Test** | 4-worker Uvicorn (`127.0.0.1:18000`): **272.3 req/s**, **14.0 ms p50**, **101.4 ms p95**, **0.0% errors** (`0 / 5,809`). Clean-copy Docker (`http://localhost:8080`): **186.0 req/s**, **101.5 ms p50**, **514.6 ms p95**, **0.0% errors** (`0 / 4,016`) |

---

## Honest Limits & Roadmap

1. **Back-test `v1` is not fully out-of-sample**: Two structural rules in `v1` (weekly Kanban replenishment for 10 consumables and the GRN/QC ledger stock fallback for 3 RMs absent from snapshots) were added after inspecting initial `Nov 1` misses. Only `v2` hyperparameters fitted on prior month(s) and `Dec 1` represent strict out-of-sample validation.
2. **Naive `v0` bias vs. line-level MAE**: Naive `v0` had lower November monthly bias (`+1.07 pts` vs `-6.39 pts` for `v2`) because large line errors (`0%` vs `100%`) cancelled in aggregate. Line-level MAE remains substantial (`34.97 pts` in Nov `v2`, `18.63 pts` in Dec `v2`).
3. **Lane-average priors for new suppliers**: Suppliers with `0` deliveries report `"No history"` in the UI and inherit domestic/import lane averages (`~12.0d` / `97.9%` QC) in readiness predictions—which can misestimate outlier vendors until deliveries accumulate.
4. **Material-only model (no line capacity)**: Orders such as `SO-143` and `SO-145` had materials arrive on time (~70% readiness) yet missed builds due to floor sequencing/assembly capacity constraints not present in the ERP tables.

**Roadmap:**
- Finite-capacity daily line-scheduling constraints alongside material BOM readiness.
- Explicit `"At Gate (Pending GRN)"` stage modeling (`gate_date < as_of` when GRN lags).
- Joint multi-blocker optimization (solving orders gated simultaneously by 2+ parts).
- Redis-backed shared cache and rate limiter for multi-node horizontal deployments.

---

## Connect

- **GitHub**: https://github.com/Gowtham5611
- **Email**: gowthamt.ai23@bmsce.ac.in
- **LinkedIn**: https://www.linkedin.com/in/gowtham-r-837a762a8/
- **Portfolio**: https://portfolio-beige-psi-e8yfm0scgi.vercel.app/


---

© 2026 Gowtham R. Shared for the Destila Full Stack assessment; all rights reserved.
