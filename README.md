# Destila Factory Readiness Intelligence

Answering two daily CEO manufacturing questions with strict `as_of` zero-leakage guarantees:
1. **How much of this month's plan can we really build on time?** Reports `Can build today`, `Expected by build date`, and a `Likely range (P10–P90)` that reconcile identically across `Month = sum(Days) = sum(Orders) = sum(Products)`.
2. **What should we chase first, and who owns it?** Ranks every material, PO, quality-check, and BOM blocker by exact unlocked units, INR value at risk, urgency, and recoverability, alongside an interactive Value Chain Inbox and What-If simulator.

> **Rights Notice:** This repository is shared solely for Destila's full-stack technical assessment. No open-source license is granted; the author retains all rights.

---

## 3-Step Run (`docker compose up`)

```bash
# 1. Place the dataset CSVs at ./data/ (ignored by git; mounted read-only into Docker):
#      ./data/tables/*.csv               (14 ERP/factory tables)
#      ./data/bonus/value_chain_inbox.csv

# 2. Start PostgreSQL + 4-worker Gunicorn API + Nginx React UI (publishes ONLY host port 8080)
docker compose up --build
#    If port 8080 is busy on your machine, override APP_PORT:
#      APP_PORT=8090 docker compose up --build

# 3. Open the app (nginx proxies /api/* internally; backend 8000 & postgres 5432 stay unexposed)
#    UI:      http://localhost:8080
#    API/Doc: http://localhost:8080/docs
```

---

## How the Score Works (5 Lines)

1. **Zero-Leakage Time Travel (`as_of`)**: `AsOfRepository` restricts orders, approvals, receipts, quality checks, actuals (`< as_of`), and stock snapshots (`<= as_of`) so no future event ever leaks into a prediction or back-test.
2. **Deterministic Allocation**: Past days use actual builds (`< as_of`). Future builds consume reserved `(rm, so)` stock first, then allocate shared free stock deterministically by `(due_date, build_date, so_id)` with zero double counting (`Pending` BOMs block at `0`).
3. **Empirical Supplier Risk**: Unreceived POs and receipts waiting for quality check are weighted by shrunk vendor/lane delivery CDFs conditioned on PO stage and days overdue (`approval lag`, `Beta IQC pass rate`, and prior-month calibration `v2`).
4. **Limiting-Part Bottleneck & Correlated Simulation**: Buildable units per line equal `min_i floor(available_i / per_unit_i)`; `500` seeded Monte Carlo trials draw one shared arrival delay per PO (parts on the same PO share the same truck).
5. **Strict Rollup & Counterfactual Ranking**: Line outputs roll up cleanly into Day, Order, Product, and Month totals (`Rs` INR only when customer price is known, else `Unknown`), and candidate actions are ranked by re-evaluating affected lines.

---

## Screenshots (100% Zoom · Light, Dark & Mobile)

| Overview (Light · `1366×768`) | Back-Test (Dark · `1366×768`) | Mobile Inbox (Light · `390×844`) |
| --- | --- | --- |
| ![Overview Light](docs/screens/overview_1366_light.png) | ![Backtest Dark](docs/screens/backtest_1366_dark.png) | ![Mobile Inbox](docs/screens/inbox_390_light.png) |

---

## Local Dev & Verification Commands

```bash
# Backend unit + leakage + math + reconciliation + perf tests (28+ tests)
cd backend && pytest tests/ -v --cov=app

# Frontend ESLint, TypeScript check, Vitest smoke suite & production Vite build
cd frontend && npm run lint && npm run typecheck && npm test && npm run build

# Concurrent 100-user load test (see docs/LOAD_TEST.md)
python scripts/load_test.py --host http://127.0.0.1:8000 --users 100 --procs 4 --duration 20
```

---

## Architecture

```
data/ (read-only CSVs, never committed)
  │
  ▼
[1. Ingest & Validate]  backend/app/ingest/loader.py
  │  Deduplicates 5 PK collisions in purchase_order_lines; preserves multi-batch actuals;
  │  logs audited DataQualityIssue records into PostgreSQL.
  ▼
[2. AsOfRepository]     backend/app/repositories/as_of_repo.py
  │  Enforces strict `< as_of` on POs/receipts/IQC/actuals & `<= as_of` on snapshots.
  ▼
[3. Pure Score Engine]  backend/app/engine/ (zero DB/file I/O)
  │  ├── supplier_model.py : Empirical Bayes vendor/lane delay CDF, conditional survival, Beta QC rate
  │  ├── readiness.py      : Deterministic stock allocation, Kanban & ledger fallbacks, 500-run vectorized MC
  │  ├── chase.py          : Incremental counterfactual deltas (verified == full re-run)
  │  ├── backtest.py       : Out-of-sample v0 / v1 / v2 evaluation & prior-month calibration
  │  └── inbox_reconcile.py: Matches engine shortages against 518 Value Chain Inbox rows
  ▼
[4. FastAPI + Gunicorn] backend/app/api/routes.py (async pre-gzipped SingleFlightCache, /metrics, /docs)
  ▼
[5. React + TS + Nginx] frontend/src/ (TanStack Query, Light/Dark themes, mobile + desktop)
```

---

## Known Limits & What I Would Do Next

1. **Line Capacity & Assembly Sequencing**: The engine measures material readiness and supplier arrival risk, not daily machine-hour or shop-floor line sequencing constraints (which held back a few material-ready orders such as `SO-143` and `SO-145`). Next: add finite-capacity daily assembly-line hours by product category.
2. **Pre-GRN Factory Gate Visibility**: `84` deliveries before `2026-11-01` had `gate_date < as_of` while `grn_date >= as_of`. We keep `grn_date < as_of` strict to guarantee zero leakage; next: model `"At Gate (Pending GRN)"` explicitly as a high-probability near-term stage.
3. **Joint Multi-Blocker Optimization**: Each chase action measures single-blocker counterfactual unlock; next: add greedy/knapsack bundle optimization for orders blocked simultaneously by 2+ missing parts.
4. **Live ERP Sync & Distributed Cache**: Replace static CSV ingest with webhook/CDC ERP sync and move `SingleFlightCache` / rate limiting to Redis for horizontal multi-host scaling.
