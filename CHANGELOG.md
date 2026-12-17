# Changelog — Destila Factory Readiness Intelligence

## `v1.0.0` — Final Release & Verified Submission

### Core Engine & Data Honesty
- **Zero-leakage `AsOfRepository`** (`backend/app/repositories/as_of_repo.py` + `memory_store.py`): enforces strict `< as_of` across POs, approvals, receipts, quality checks, and builds, and `<= as_of` across inventory snapshots.
- **Readiness & Risk Model** (`readiness.py`, `supplier_model.py`, `backtest.py`): deterministic reserved-before-free allocation, Empirical Bayes vendor/lane delivery delays with overdue hazard, Beta-smoothed QC pass rates, `500`-draw truck-correlated fixed-seed Monte Carlo, `>=90%` Safe-to-Promise dates, and out-of-sample `v2` calibration (`Oct -> Nov`, `Oct+Nov -> Dec`).
- **Counterfactual Chase List & Call Sheet** (`chase.py`): incremental delta ranking verified equal to full re-runs, owner-grouped printable buyer call sheets, and deterministic supplier follow-up templates.
- **Value Chain Inbox & Data Integrity**: deduplicated exposure by `(so_id, fg_code, build_date)` (`Rs 34.80 Cr` vs naive `Rs 179.72 Cr`), zero-delivery `"No history"` vendor columns vs `"Assumed (Lane Avg)"`, `Unknown` marker on missing prices/snapshots, and Plan Integrity (`v2.3`).

### UI, Hardening & Infrastructure
- **Production Stack**: PostgreSQL 16 + 4-worker Gunicorn/Uvicorn API (`SingleFlightCache`, pre-gzipped responses, `/metrics`) behind Nginx on a single exposed port (`APP_PORT`, default `8080`).
- **Accessible Responsive UI**: 10-second Overview, breadcrumb Drill-Down, What-If Simulator, Inbox CEO/Buyer views, Back-Test comparison, Data Trust & Model Card, `>=16px` body & `>=14px` tables, light/dark/system themes, and verified `390–1920px` layouts (`1440×900` gallery).
- **Quality & CI Gates**: Resolved all `21` `mypy` type errors cleanly, added invented CI fixture CSVs (`backend/tests/fixtures/`), verified `32 passed, 2 skipped` (`requires_data`) in Linux CI and `34 passed` locally, and separated private submission artifacts into git-ignored `submission_private/`.
