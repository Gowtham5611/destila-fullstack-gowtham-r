# Destila Factory Readiness Intelligence

An end-to-end decision layer answering two daily factory questions with strict zero-leakage (`as_of`) guarantees:
1. **How much of this month's plan can we really build on time?** (`Can build today`, `Expected by build date`, and `Monte Carlo P10–P90` range — reconciling identically across `Month = Days = Orders = Products`.)
2. **What should we chase first, and who owns it?** (Counterfactual-ranked actions with exact extra units, readiness points, and INR value unlocked.)

---

## 3-Step Run (`docker compose up`)

```bash
# 1. Place factory CSVs in ./data/ (excluded from git; mounted read-only into Docker):
#      ./data/tables/*.csv  (14 ERP/factory tables)
#      ./data/bonus/value_chain_inbox.csv

# 2. Start PostgreSQL + Gunicorn API + React/Nginx UI (publishes ONLY host port 8080)
docker compose up --build
#    If port 8080 is busy on your machine, override APP_PORT:
#      APP_PORT=8090 docker compose up --build

# 3. Open the app (nginx proxies /api/* internally; backend 8000 & postgres 5432 stay internal)
#    UI:      http://localhost:8080
#    API/Doc: http://localhost:8080/docs
```

### Local Dev / Test Commands
```bash
# Backend unit + leakage + math + reconciliation + perf tests (28 tests, 92% coverage)
cd backend && pytest tests/ -v --cov=app

# Frontend ESLint, TypeScript check, Vitest smoke suite & production Vite build
cd frontend && npm run lint && npm run typecheck && npm test && npm run build

# Concurrent 100-user load test (see docs/LOAD_TEST.md)
python scripts/load_test.py --host http://127.0.0.1:8000 --users 100 --procs 4 --duration 20
```

---

## Architecture

```
data/ (read-only CSVs)
  │
  ▼
[1. Ingest & Validate]  backend/app/ingest/loader.py
  │  Deduplicates 5 PK collisions in purchase_order_lines; preserves multi-batch actuals;
  │  logs 13 audited DataQualityIssue records into PostgreSQL.
  ▼
[2. AsOfRepository]     backend/app/repositories/as_of_repo.py
  │  Enforces strict `< as_of` on POs, approvals, receipts, IQC, actuals, and `<= as_of`
  │  on inventory snapshots at the SQL layer (zero future leakage).
  ▼
[3. Pure Score Engine]  backend/app/engine/ (zero DB/file I/O)
  │  ├── supplier_model.py : Empirical Bayes vendor/lane delay CDF, conditional PO-age survival, Beta IQC pass rate
  │  ├── readiness.py      : Deterministic stock allocation, Kanban & ledger fallbacks, 500-run vectorized MC
  │  ├── chase.py          : Incremental counterfactual deltas per blocker (verified == full re-run), urgency × recoverability ranking
  │  ├── backtest.py       : Out-of-sample v0 / v1 / v2 evaluation & prior-month calibration
  │  └── inbox_reconcile.py: Matches engine shortages against 518 Value Chain Inbox rows (481/518 matched at Dec 15)
  ▼
[4. FastAPI]            backend/app/api/routes.py (async pre-gzipped SingleFlightCache, OpenAPI @ /docs, /metrics, 272 req/s @ 100 VUs)
  ▼
[5. React + TS UI]      frontend/src/ (TanStack Query, Light/Dark themes, mobile + desktop · Overview, Drill-Down, Chase, What-If, Inbox, Back-Test, Data Trust)
```

---

## Limits & What I Would Do Next

1. **Line Capacity & Sequencing Constraints**: The engine models material readiness and supplier risk, not machine-hour / assembly-line capacity (which explains why a few material-ready orders like `SO-143` or `SO-145` still slipped on the shop floor). Next step: add finite-capacity daily line-hour caps per product family.
2. **Pre-GRN Gate Visibility**: `84` deliveries before `2026-11-01` had `gate_date < as_of` while `grn_date >= as_of`. We kept `grn_date < as_of` strict for zero-leakage testing; in production, exposing `"At Factory Gate (Pending GRN)"` as a distinct high-probability stage would sharpen short-horizon forecasts.
3. **Interactive Multi-Action Optimization**: Counterfactual chase currently ranks single blockers independently; adding greedy/knapsack bundle optimization would handle joint multi-part bottlenecks where two missing parts block the same FG simultaneously.
4. **Live ERP Sync & Alerting**: Replace static CSV ingest with scheduled webhook/CDC sync and Slack/email morning digests per buyer (`My Work` queue).
