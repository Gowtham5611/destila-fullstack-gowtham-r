# AI Usage & Engineering Log (`04_AI_USAGE.md`)

## AI Tools Used
- **Claude**: wrote and refined my prompts and did strict reviews of screenshots and results.
- **Antigravity** *(confirm exact model name shown in the app)*: built the code.
- **ChatGPT**: helped me understand the task and the first roadmap.

## How I Used AI & Authorship Split
- The code was mostly AI-written, and directed, tested, and reviewed by me.
- Exact split estimate: **[PLACEHOLDER: I will enter my own honest % AI-written vs % human-directed/reviewed breakdown here — no invented percentages]**.

## Key Prompts I Used
- **[PLACEHOLDER — Prompt 1: Data audit, ER diagram, anomaly counts & initial score design before coding]**
- **[PLACEHOLDER — Prompt 2: Strict `as_of` zero-leakage architecture, counterfactual chase list & Value Chain Inbox]**
- **[PLACEHOLDER — Prompt 3: Production hardening pass — performance profiling, correctness bugs, theme/mobile polish & load testing]**
- **[PLACEHOLDER — Prompt 4: Honesty audit, Safe-to-Promise / call sheet differentiators, and GitHub Actions CI root-cause fix]**

## Mistakes Found & Fixed During Development

These real issues were identified and resolved during testing, hardening, back-testing, and CI checks:

1. **Hung Back-Test and Data Trust tabs**: Re-computing supplier models, uncached Monte Carlo loops, and counterfactuals synchronously per request stalled Back-Test and Suppliers tabs. Fixed via vectorized NumPy draws, incremental delta counterfactuals (`test_counterfactual_incremental_equals_full_rerun`), pre-gzipped `SingleFlightCache`, startup cache warming, and frontend 10s timeouts with explicit Retry states.
2. **November (`2026-11-01`) view showing December data**: Stale drill-down dates and explanations showed December dates when switching months. Fixed by deriving all views from one URL `(as_of, plan)` state (`useUrlState.ts`) and verifying via `test_nov1_and_dec1_never_show_future_dates_or_wrong_month_days`.
3. **`"Ready"` badge shown next to a shortage reason**: Status badge thresholds previously diverged from line short reasons. Unified threshold derivation in `statusMeta` and enforced via `test_status_consistency_ready_never_paired_with_short_reason`.
4. **Mixed `Cr` and `L` currency units in one sentence**: Standardized all money formatting on Indian grouping via one helper (`fmtInr` — always `Rs X Cr` at `>= 1 Cr`, `Rs Y L` below).
5. **Inbox reconciled at the wrong date & double-counted across parts**: `value_chain_inbox.csv` is a fixed 15 Dec 2026 export (`518` rows), so comparing against `as_of=2026-11-01` and matching at day-granularity yielded `3,094` false mismatches, while summing row exposure double-counted multi-part shortages (`Rs 179.72 Cr` naive vs **`Rs 34.80 Cr`** deduplicated across `99` unique lines). Fixed reconciliation to always use `2026-12-15` and deduplicate by `(so_id, fg_code, build_date)`.
6. **Invented supplier values for zero-delivery vendors**: Vendors with `0` deliveries previously displayed lane/global fallback metrics without clear separation. Updated API (`None`) and UI (`"No history"`) alongside a separate `"Assumed (Lane Avg)"` column (`test_suppliers_zero_deliveries_honest_none`).
7. **Unverified timeline / post-cutoff disclosures in initial roadmap & `v1`**: Corrected unverified deadline/status assumptions in docs and explicitly labeled post-test-month `v1` heuristics (weekly Kanban replenishment for `10` zero-PO consumables and GRN/QC ledger fallback for `3` RMs missing from snapshots) as `not fully out-of-sample`.
8. **CI failure after first push**: GitHub Actions run #1 failed in `Type-check with mypy` (`21` type errors across `6` files), and Linux clean-checkout testing without `data/` revealed `25` tests failing/erroring on missing CSVs. Fixed all `21` type errors cleanly (`0` issues in `23` files) and added invented fixtures under `backend/tests/fixtures/` so CI runs `35` real tests (while `2` full-dataset tests mark `requires_data` and deselect transparently in CI).
9. **Other engineering catches**: Preserved `39` multi-batch keys (`325` rows) in `production_actuals.csv` (`0` exceed SO qty), added `[snapshot_date, as_of)` 6-day roll-forward, fixed PostgreSQL `ACCESS SHARE` vs `DROP TABLE` deadlock during cold Docker seed, and switched Safe-to-Promise QC checks from deterministic `qty * pass_rate` scaling to seeded Bernoulli pass/fail trials (`mc_seed + 101`).

## Mistakes I Caught
- **[PLACEHOLDER — I will describe the specific assumptions, UI inconsistencies, and edge-case bugs I caught while reviewing and testing the app myself]**

## What I Would Do Differently Next Time
- Enforce a schema, missing-snapshot, and zero-PO coverage check across all BOM materials on Minute 1 before writing allocation logic, and run Linux container CI gates (`ruff` + `mypy` + clean-checkout `pytest`) locally before the very first push.
