# Architecture — Destila Factory Readiness Intelligence

## Data Flow & Module Boundaries

Every component uses strict layering (`ingest` -> `repositories (as_of)` -> `pure engine` -> `API + cache` -> `nginx` -> `React UI`) so no prediction or back-test can ever read events dated on or after `as_of`, and all screen totals reconcile identically.

```mermaid
flowchart LR
  CSV["data/ CSV Files<br/>(tables/*.csv + inbox; not in git)"] --> LOADER["backend/app/ingest/loader.py<br/>CSV parse, dedup &amp; audit checks"]
  LOADER --> PG["PostgreSQL 16 (models.py)<br/>+ repositories/memory_store.py"]
  PG --> REPO["backend/app/repositories/as_of_repo.py<br/>Strict cutoff: no data &gt;= as_of"]

  subgraph ENG["backend/app/engine/ (Pure Python, Zero I/O)"]
    direction TB
    SM["supplier_model.py<br/>Empirical Bayes delays &amp; Beta IQC"]
    RD["readiness.py<br/>Deterministic allocation &amp; Monte Carlo"]
    CH["chase.py<br/>Incremental counterfactual chase list"]
    BT["backtest.py<br/>Out-of-sample v0 / v1 / v2 eval"]
    INB["inbox_reconcile.py<br/>Engine-vs-inbox &amp; exposure dedup"]
  end

  REPO --> SM & RD & CH & BT & INB
  ENG --> API["backend/app/api/routes.py + cache.py<br/>FastAPI, pre-gzip SingleFlightCache"]
  API --> NGINX["frontend/nginx.conf<br/>Single exposed host port (APP_PORT)"]
  NGINX --> UI["frontend/src/<br/>React + TypeScript + TanStack Query"]
```

---

## How a Score Is Computed (5 Lines)

1. **Zero-Leakage Time Travel (`as_of`)**: `AsOfRepository` restricts orders, approvals, receipts, quality checks, and builds to `< as_of` and reads only the latest warehouse snapshot `<= as_of`.
2. **Actuals vs. Deterministic Allocation**: Past dates use actual builds; future dates satisfy `Pending` BOM lines at `0`, consume `(rm, so)` reserved stock first, and allocate shared free stock deterministically by customer due date with no double counting.
3. **Empirical Supplier & Quality Risk**: Open POs and uninspected dock receipts are weighted by vendor-shrunk lane delivery CDFs conditioned on PO stage/days overdue and Beta-smoothed IQC pass rates (`v2` calibrated strictly on prior completed months).
4. **Limiting-Part Bottleneck & Same-Truck Simulation**: Line buildable units equal `min_i floor(available_i / per_unit_i)`; 500 fixed-seed Monte Carlo trials draw one shared arrival delay per PO (`P10–P90` band + `>=90%` Safe-to-Promise dates).
5. **Identical Rollups & Ranked Chase Actions**: Month totals reconcile to Day, Order, and Product sums (`Unknown` where price or stock is missing), and counterfactual chase re-runs isolate unlocked units, customer INR, and action owners.

---

## Verified Repository Map

| Layer | Module Paths | Responsibility |
|---|---|---|
| **Boot & DB** | `backend/app/bootstrap.py`, `backend/app/db/models.py`, `backend/app/db/session.py` | Idempotent Postgres schema setup, CSV ingest, and pre-fork startup cache warmup |
| **Ingest & Audit** | `backend/app/ingest/loader.py` | Deduplicates `purchase_order_lines` PK repeats; logs 13 `DataQualityIssue` records |
| **As-Of Store** | `backend/app/repositories/as_of_repo.py`, `backend/app/repositories/memory_store.py` | Dual SQL + immutable in-memory slicing guaranteeing zero leakage past `as_of` |
| **Pure Engine** | `backend/app/engine/{readiness,supplier_model,chase,backtest,inbox_reconcile,types}.py` | Stateless readiness scoring, calibrated risk, counterfactual chase, back-tests |
| **API & Cache** | `backend/app/main.py`, `backend/app/api/{routes,schemas}.py`, `backend/app/cache.py` | ASGI metrics/rate-limit middleware, single-flight pre-gzipped LRU cache (`v2.3`) |
| **Frontend** | `frontend/src/{App,api/client,hooks/useUrlState,components/*}.tsx` | URL-synced `(as_of, plan, tab)` workspace, Recharts visuals, WCAG AA light/dark UI |
