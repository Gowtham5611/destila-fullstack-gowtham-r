# AI Engineering Log — Destila Factory Readiness Intelligence

## Session Summary (2026-12-16)
- **Prompt 1 (Audit & Architecture)**: Audited all 14 tables + 518 inbox rows before writing code. Documented ER diagram, 13 data issues, and score parameter table.
- **Mistake Caught #1 (`production_actuals`)**: Initially flagged 39 repeated `(build_date, so_id, fg_code)` keys as duplicates. Verified sums against `sales_order_lines.qty` (`0` cases exceed SO qty) — preserved all 325 rows as multi-batch/shift builds.
- **Mistake Caught #2 (Kanban Consumables)**: Treating `RM-SCR-0408` and 9 zero-PO consumables as non-replenishing starved 75% of Nov/Dec plans after day 3 (`1.56%` Nov prediction). Verified `0` POs, `20k–60k` weekly snapshots, and `0` inbox rows; added weekly ISO-week Kanban replenishment for future builds while keeping `can_build_today` physically capped.
- **Mistake Caught #3 (Missing Snapshot RMs)**: `RM-BKP-60`, `RM-ICH-0001`, `RM-MTB-75` have `0` rows in `inventory_snapshots.csv` despite `27,414` QC-passed units in stores on Dec 15. Added audited GRN/QC-ledger fallback flagged in Data Trust Center (`1.56% -> 47.60%` in Nov back-test).
- **Mistake Caught #4 (6-day Monday Snapshot Gap on Nov 1)**: `103` receipts passed QC between `2026-10-26` and `2026-10-31`. Added `[snapshot_date, as_of)` roll-forward without future leakage.
- **Mistake Caught #5 (Windows Rollup / What-If Screenshot Timing)**: Fixed `postcss` version and `@rollup/wasm-node` override for cross-platform Vite/Vitest builds; re-captured `03_what_if.png` after confirming `Run What-If` response finished (`+3.78 pts`, `+954 u`).
