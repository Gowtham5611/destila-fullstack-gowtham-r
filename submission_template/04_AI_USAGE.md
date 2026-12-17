# AI Usage & Engineering Log (`04_AI_USAGE.md`)

## Tools Used
- **Antigravity (Gemini 4 Hydrogen, High)** — Full-stack architecture, CSV data auditing, score engine implementation, out-of-sample back-testing, FastAPI/React/Docker engineering, and automated test authoring.

## 5 Most Important Prompts (and What Came Back)
1. **Prompt 1 — Data Audit First, Code Second**: *"inspect the repo and the data, then output (a) an ER diagram of how the tables join, (b) the list of data problems found with counts, (c) your proposed parameter table, then immediately begin implementation."*
   - **Outcome**: Produced exact counts of all 13 data issues (5 duplicate `po_line_id`s, 39 multi-batch `production_actuals` keys, 4 missing-price plan lines on `SO-128`, 3 cancelled-SO plan lines on `SO-113`, 32 pending BOM lines, 65 draft POs, 24 uninspected receipts, 346 missing `gate_date`s, out-of-order dates, and 41 Jan-deferred plan lines).
2. **Prompt 2 — Strict `as_of` Boundary & Zero Leakage**: *"All logic takes an as_of date. No data after as_of may influence a prediction (no leakage). Enforce at the data-access layer, not by convention."*
   - **Outcome**: Built `AsOfRepository` enforcing `< as_of` at the SQL query level, masking future PO approvals/gate dates to `None`, and verified with `test_as_of_masks_future_approval_and_future_qc`.
3. **Prompt 3 — Pure-Function Score Engine & Invariant Suite**: *"Pure-function score engine... Totals must reconcile: month = sum of days = sum of orders = sum of products... Counterfactual chase list... Monte Carlo over supplier-delay distributions."*
   - **Outcome**: Separated `app/engine/` completely from SQLAlchemy I/O, built 400-run truck-correlated Monte Carlo, counterfactual chase ranking, and 17 pytest assertions covering every invariant.
4. **Prompt 4 — Failure Analysis Driven by Back-Test**: *"Never tune on the test month. Report honestly if something does not improve, and why. Write 03_BACKTEST.md with the failure analysis."*
   - **Outcome**: Running the Nov 1 back-test uncovered two silent traps (`1.56% -> 47.60%` after fixing weekly Kanban consumables, missing-snapshot GRN/QC ledger for 3 RMs, and the 6-day Monday snapshot roll-forward).
5. **Prompt 5 — Value Chain Inbox & 10-Second Clarity**: *"Make 518 problems easy to digest... Customer > SO > FG > RM > stage tree... CEO view and My work presets... Inbox reconciliation."*
   - **Outcome**: Built interactive collapsible tree, CEO value-at-risk breakdown, buyer queue, CSV export, and automated engine-vs-inbox reconciliation (`matched`, `inbox-only`, `engine-only`).

## Mistakes Caught & Fixed During Development
1. **Mistake #1 — Treating `production_actuals` repeated keys as duplicates**: Initial assumption could have deduplicated `(build_date, so_id, fg_code)`, which would have erased 103 legitimate build rows (`e.g. 2026-12-14 SO-155 CH-90-AS = 100 + 100 = 200 = SO qty`). Caught by cross-checking sums against `sales_order_lines.qty` (`0` cases exceeded SO qty).
2. **Mistake #2 — Draining Kanban screws across the whole month on day 1**: Treating `RM-SCR-0408` (`46,228` free stock, `0` POs) as a static non-replenishing pool starved 75% of the factory after day 3 and put `Raise PO RM-SCR-0408` at #1 on the Chase List. Caught via November back-test (`1.56%`!) and verified across all 12 snapshots + inbox (`0` inbox rows).
3. **Mistake #3 — Silent zeroing of 3 RMs omitted from `inventory_snapshots.csv`**: `RM-BKP-60`, `RM-ICH-0001`, and `RM-MTB-75` had `0` rows in `inventory_snapshots.csv` despite `27,414` QC-passed units in stores! Caught via Nov 1 back-test miss inspection (`SO-134`, `SO-136`, `SO-139`) and replaced with an audited GRN/QC-ledger fallback flagged in Data Trust Center.
4. **Mistake #4 — Missing 6-day roll-forward between `2026-10-26` snapshot and `2026-11-01`**: `103` receipts passed QC between Oct 26 and Oct 31; subtracting them from open POs without adding them to stores caused `PO-4624` (`1,350` units) to vanish on Nov 1. Fixed via `[snapshot_date, as_of)` roll-forward.
5. **Mistake #5 — Frontend `postcss` / Rollup Windows native addon block**: `postcss@^10.4.24` didn't exist and Windows Smart App Control blocked `rollup.win32-x64-msvc.node`. Switched to `postcss@^8.4.49` and `@rollup/wasm-node` override so Vitest and Vite build run identically on Windows and Linux Docker.
6. **Mistake #6 — Hardening bugs caught via counterfactual equality, reconciliation, & 100-VU load testing**:
   - **IQC-clear pool double-counting**: Incremental counterfactual tests (`test_counterfactual_incremental_equals_full_rerun`) caught that clearing quality checks had to convert `in_iqc_pool` directly into usable stock rather than leaving it in PO supply. Fixed so incremental == full re-run within `< 0.01` units.
   - **Inbox vs Engine key mismatch (`3,094` false engine-only count)**: Reconciling on `(so_id, fg_code, rm_code, build_date)` inflated mismatches against the 518 unique `(so_id, fg_code, rm_code)` rows in `value_chain_inbox.csv`; aligning keys raised matched rows to **481 / 518** (`37` inbox-only, `34` engine-only).
   - **Event-loop & GZip bottleneck under 100 concurrent users (`27 -> 272.3 RPS`)**: Synchronous `Depends(get_db)` + per-request Pydantic `.model_dump()` + `GZipMiddleware` saturated at 27 RPS (`8.3s` p95). Switching to `async` pre-gzipped `SingleFlightCache` hits and pure-ASGI middleware lifted 100-VU throughput to **272.3 req/s** at **101.4 ms p95** and **0.0% errors** (`docs/LOAD_TEST.md`).
7. **Mistake #7 — Real Bugs Caught During Final Hardening & Honesty Pass (Parts A–E)**:
   - **PostgreSQL `ACCESS SHARE` vs `DROP TABLE` deadlock on cold Docker startup**: Reading `Customer` count before `Base.metadata.drop_all()` held an open read transaction on the same connection in `loader.py`, hanging clean `docker compose up --build`. Fixed with `db.commit()` + pre-fork `app.bootstrap` warmup.
   - **Inbox exposure double-counting (`Rs 179.72 Cr` naive sum vs `Rs 34.80 Cr` deduplicated)**: Summing `value_at_risk` across all 518 RM-stage rows multiplied each order line by the count of missing components. Fixed by deduplicating on `(so_id, fg_code, build_date)` and surfacing the exact reconciliation.
   - **Multiplicative IQC yield blocking `Safe-to-Promise >= 90%`**: Scaling incoming PO quantities by `shrunk_pass_rate < 1.0` inside deterministic capacity checks prevented any PO-dependent order from reaching `100%` of `req_rm`. Fixed by evaluating a seeded Bernoulli QC clearance mask (`mc_seed + 101`) per PO trial (`7` Dec and `4` Jan orders cleanly reach `>= 90%` within `90d`).
   - **Honest back-test provenance**: Disclosed in `03_BACKTEST.md` and the UI that November `v1` includes two heuristics discovered after seeing Nov 1 (`not fully out-of-sample`), while `v2` (Oct-calibrated) and December 1 are out-of-sample.

## Authorship Split
- ~75% AI-generated first draft across backend, engine, tests, React UI, and Docker setup; ~25% human-directed data auditing, edge-case diagnosis, parameter calibration review, and verification.

## What I Would Prompt Differently Next Time
- Require a **zero-PO / missing-snapshot coverage check** on all BOM parts before writing the very first line of allocation code, so Kanban consumables and missing snapshot tables are surfaced on Minute 1 instead of during back-testing.
