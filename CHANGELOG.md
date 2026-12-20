# Changelog — Destila Factory Readiness Intelligence

## `v1.1.4` — Final Documents-Only Release (`20 Dec 2026`)

- **`04_AI_USAGE.md` & `00_SUBMISSION.txt`**: Updated both template and private copies with the final AI-tool breakdown (ChatGPT ~10% one chat with shared link, Claude ~30%, Antigravity ~60%), exact prompt cross-references to `05_ai_transcripts/claude_chat.md`, and unchanged headings / personal placeholders.
- **Documentation Consistency**: Synced `README.md` (`41` local / `39` CI fixture tests, What-If `Expedite PO` vs `Approve draft PO only` and disabled overdue `+5d` preset) and recorded `v1.1.2`, `v1.1.3`, and `v1.1.4` verification in `docs/RELEASE_CHECK.md`. No code or app changes.

---

## `v1.1.3` — Overdue Date-Shift Guard & Unrounded Point Delta (`20 Dec 2026`)

- **What-If Delay Preset (`SimulatorView.tsx`)**: Disabled `"Supplier delivers 5 days late"` when `promised_date < as_of` with plain-English note: *"This PO is already overdue, so moving its date does not mean a later delivery."* Added `test_delay_preset_never_increases_readiness_for_not_due_pos` (`5/5` passed in `test_perf_and_counterfactual.py`).
- **Rounding Consistency (`routes.py`)**: Computed `/api/simulate` `delta_pct_points` from unrounded `expected_units / planned_units * 100` so `PO-4785` displays `+3.67 pts` identically on both What to Chase and What-If. Verified green on GitHub Actions Run `#19` (`e615a4c`).

---

## `v1.1.2` — Chase List ↔ What-If Parity (`20 Dec 2026`)

- **Simulator Alignment (`SimulatorView.tsx`, `ChaseListView.tsx`)**: Exposed `expedite_po_ids` (`Expedite PO`) so clicking **Simulate** on `Approve PO` or `Chase Vendor` matches What to Chase (`PO-4785` → `+926 u`), labelled **Approve draft PO only** (`+100 u`) and **Mark PO arrived** (`+954 u`), and added `test_top_10_actions_match_simulate_api` + Playwright `CHASE_SIM_MATCH_OK`. Verified green on GitHub Actions Run `#18` (`d022d32`).

---

## `v1.1.1` — Final Presentation-Readiness Pass (`20 Dec 2026`)

- **Dynamic Row-Counts Check (`routes.py`, `TrustAndSuppliersView.tsx`, `02_DATA_NOTES.md`)**: Bumped `PARAMS_VERSION = "v2.7"` and added a dynamic `row_counts` query (`SELECT COUNT(*)` from `receipts` and `quality_checks`) surfaced under the Data Trust Center freshness strip: *"Row counts: the pack's text says 2,205 deliveries and 2,181 quality checks; the CSV files contain 2,196 and 2,172 (9 fewer each). The app uses the files."* Verified in `test_inbox_backtest_and_data_quality`.
- **Submission & Documentation Hygiene**: Added the ChatGPT shared link to `submission_template/04_AI_USAGE.md`, confirmed `0` wrong-deadline claims across tracked/submission files, and added repo-only `docs/DEMO_CHEATSHEET.md` strictly populated from live Docker API responses with a 5-minute demo timing plan.
- **Verification**: `ruff`: `All checks passed!`; CI-style `pytest` (`CI=true`, no `data/`): `37 passed, 2 deselected`; full local `pytest` (with `data/`): `39 passed`; frontend `eslint`/`tsc`/`vitest`/`vite build`: clean (`4` passed); Playwright `smoke.mjs` & `verify_demo_state.mjs`: `PRESENTER_PARITY_OK: true`, all 10 tabs `214–295 ms` (`0` stuck spinners), `ROW_COUNTS_NOTE` verified, `11` PNGs `< 145 KB`.

---

## `v1.1.0` — Shared Blockers, Deferred-Lines List & Monday Readiness Trend (`20 Dec 2026`)

- **Shared Blockers (`ChaseListView.tsx`, `/api/actions`)**: Added a `"Shared blockers"` panel showing the Top 5 parts and Top 5 vendors holding back the most unique orders across chase actions (deduplicated order counts, units, INR value unlocked, and one-click `Action #R →` jump links).
- **Deferred-Lines List (`OverviewView.tsx`, `readiness.py`, `schemas.py`)**: Added an expandable list under the reported-vs-deferred score (`41` lines / `4,350` units in December) showing sales order, customer, original due date, moved-to date, qty, and INR value (`Unknown` where price is missing), reconciling identically to `deferred_out_units` and `deferred_out_lines`.
- **Readiness Trend (`OverviewView.tsx`, `GET /api/readiness/trend`)**: Added `"How this month's score moved"` showing readiness as of each Monday from the first Monday of the plan month up to `as_of`, precomputed & warmed via `SingleFlightCache`, omitting earlier points with a plain-English note when the plan is draft or before the first Monday, and guaranteeing the final point matches the headline score.
- **Verification**: All merge gates passed on branch `extras` (`b4dff92`, Actions Run `#14` green in `46s`; `39/39` local `pytest`; `100`-VU load test `p95 = 42.0 ms` vs `101.4 ms` baseline; fresh-clone `docker compose up -d --build` in `49 s`; Playwright `TREND_FINAL_OK`, `DEFERRED_LINES_OK rows=41`, `SHARED_BLOCKERS_OK`, `HEADER_SINGLE_ROW_OK`, `NUMBERS_AGREE_OK`).

---

## `v1.0.2` — Code Freeze, Single-Row Header, Chase Confidence & Clean Pack (`20 Dec 2026` submission)

- **UI & Navigation Polish (`bd03fd4`)**: Removed the `"Bonus"` badge/word across the UI and README tab names (standardizing on `"Value Chain Inbox"`), fixed the desktop header (`>= 1280px`) onto one single non-wrapping row (`logo`, full search input placeholder, `as_of`, `plan`, quick dates, `Presenter`, `Tour`, `Theme`) with clean collapsed controls menu below `1280px`, and tightened mobile (`390×844`) header spacing for `0` horizontal overflow.
- **Chase Action Confidence & Cross-Order Indicators (`c6e1773`)**: Derived per-action `Confidence` (`High` / `Medium` / `Low`) strictly from vendor delivery history before `as_of` and existing `RECOVERABILITY` weights (documented in Chase List `"How is this calculated?"`), displayed `"Also affects N other orders"` from the action-to-order mapping, bumped `PARAMS_VERSION = "v2.5"`, and added `test_chase_confidence_and_affected_orders`.
- **Clean Submission Bundle (`20261220`)**: Synced all submission documents to `20 Dec 2026`, aligned `00_SUBMISSION.txt` and `04_AI_USAGE.md` verbatim with pack requirements, pruned `06_video` / helper files, verified `36/36` CI fixture tests (`2` `requires_data` deselected) and `38/38` local tests, and rebuilt `08_code.zip` from tagged `v1.0.2`.

---

## `v1.0.1` — Final Polish, CEO Decision Views & CI Verification (`20 Dec 2026` submission)

### Repository Cleanup, Plain-English Copy & Cross-Screen Agreement (`P0`)
- **Repo Hygiene & Connect (`5dca336`, `d9acff8`, `52e95a2`)**: Untracked and git-ignored `00_START_HERE_Requirements.html` and `frontend/tsconfig.tsbuildinfo`, organized test imports per `backend/pyproject.toml`, verified zero forbidden tracked/historical artifacts, and updated `README.md` with GitHub/email/LinkedIn/Portfolio links plus a 1-hero + 2-column `50%` screenshot gallery (`1440×900` desktop `< 140 KB` + `390×844` mobile, verified logged-out on GitHub with `0` broken images).
- **Inbox Stage Order (`test_inbox_stage_order`)**: Standardized stage filtering, counts, and display to exact order: `BOM not approved`, `PO not raised`, `PO awaiting approval`, `PO raised (with supplier)`, `Partly received`, `In quality check`, `Received short`.
- **Plain Language & `10`-Second Test**: Replaced leftover user-visible statistical jargon with plain words (technical formulas tucked inside expandable `"How is this calculated?"` blocks) and added `docs/TEN_SECOND_TEST.md`.
- **Automated Playwright Verification (`frontend/e2e/smoke.mjs`)**: Verified identical headline readiness (`31.7%`) across Overview, Morning Brief, Chase List, and What-If baseline, full `5`-click drill-down (`Month -> Day -> Order -> Product -> Part -> PO & Supplier`), and on-screen `Month = sum(Days) = sum(Orders) = sum(Products)` across `2026-11-01`, `2026-12-01`, and `2026-12-15`.

### Differentiators, Back-Test Experiment & Release Packaging (`P1`–`P2`)
- **January `"Start Now"` View (`StartNowView.tsx`, `GET /api/start-now`)**: Computes `order_by_date = earliest_build_date - lead_time` (`p90` strictly before `as_of`, flagging `"Not enough history"` when `< 5` deliveries), marks overdue items, and matches Chase List units/INR unlocks identically (`test_start_now_and_same_truck_evidence`, `test_lead_time_p90_ignores_future_receipts`).
- **CEO Morning Brief (`MorningBriefView.tsx`) & Presenter Mode**: Added a print-ready one-pager (`Download PDF` print styles) answering both CEO questions, an Overview Track Record badge sourced dynamically from `/api/backtest`, a Presenter Mode toggle (`18px` base, secondary cards hidden, verified at `1366×768`), Same-Truck Delivery Evidence on PO detail, and a 6-step Guided Tour + About requirements map (`AboutView.tsx`).
- **Honest Negative Back-Test Experiment**: Tested PO-stage calibration on `Oct+Nov` against `2026-12-01`; rejected per pre-committed rule because Line MAE (`17.16 > 16.20`) and Product MAE (`15.55 > 15.02`) worsened (`submission_template/03_BACKTEST.md` Section 6).

---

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
