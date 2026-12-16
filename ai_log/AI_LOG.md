# AI Engineering Log — Destila Factory Readiness Intelligence

## Session Start (2026-12-16)
- **Key Prompt 1**: Initial take-home brief & constraints: FastAPI + Python (pandas validation, pure-function score engine), React + TypeScript + Tailwind + Recharts, PostgreSQL, Docker Compose, Pytest, Vitest/Playwright, strict `as_of` leakage protection, 3-number readiness output ("Can build today", "Expected by build date", "Monte Carlo range"), Counterfactual Chase List, Plan Integrity, Data Trust Center, Inbox Reconciliation, Back-test (Nov 1 & Dec 1), and Bonus Value Chain Inbox.
- **Data Audit Findings (Verified Before Coding)**:
  1. `purchase_order_lines.csv` has 5 exact primary-key duplicate `po_line_id` rows (`PO-4184-1`, `PO-4206-1`, `PO-4250-1`, `PO-4258-1`, `PO-4266-1`). Caught during CSV audit; deduplicating fixes PO line totals while `receipts` already matches `qty_received` 1:1.
  2. `production_actuals.csv` has 39 `(build_date, so_id, fg_code)` keys with multiple rows. Initial hypothesis might have been "dedupe on key", which would have destroyed legitimate multi-batch builds! Checking sums against `sales_order_lines.qty` and `production_plan.planned_qty` proved 0 cases exceed planned/SO qty (e.g. `2026-12-14 SO-155 CH-90-AS`: `100 + 100 = 200 = SO qty`). Policy: preserve all rows as multi-batch/shift builds.
  3. `(SO-128, CH-60-BB)` appears on 4 December plan lines (800 units) and 12 inbox rows with blank `value_at_risk`, because `sales_order_lines.csv` only has `CH-75-AB` for `SO-128`. Policy: mark order value as `Unknown` (never 0) and flag in Data Trust Center.
  4. 3 plan lines (`PL-00823..PL-00825`, 300 units) belong to cancelled sales order `SO-113`. Flagged visibly and excluded or separated cleanly with audit trail.
  5. 41 plan lines (4,350 units) in `2027-01 draft v1` belong to SOs with `due_date <= 2026-12-31` (deferred out of December). Feeds Plan Integrity ("Reported" vs "Honest" score).
