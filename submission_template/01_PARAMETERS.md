# Score Parameters & Methodology (`01_PARAMETERS.md`)
*Updated: 20 Dec 2026*

All readiness calculations are deterministic, strictly scoped to `as_of` (no future data leaks past the SQL repository layer), and reconcile identically across `Month = sum(Days) = sum(Orders) = sum(Products)`.

---

## Core Readiness Equations

For each plan line $L = (\text{plan\_line\_id}, \text{build\_date}, \text{so\_id}, \text{fg\_code}, \text{planned\_qty})$:

- **Past plan lines (`build_date < as_of`)**: Use deterministic allocation of `production_actuals` in that month strictly `< as_of` (capped at `planned_qty`). Any extra actuals built for earlier months' carryovers are reported separately as `carryover_catchup_built`.
- **Future plan lines (`build_date >= as_of`)**:
  - If the FG has any `pending` BOM line, `can_build_today = 0`, `expected = 0`, `low = high = 0` (`BOM not approved`).
  - Otherwise, for each approved BOM raw material $i$ needing $\text{required}_i = \text{planned\_qty} \times \text{qty\_per\_fg}_i$:
    1. Consume **reserved stock** `(rm_code, so_id)` from the latest inventory snapshot $\le \text{as\_of}$.
    2. Consume **free stock** `(rm_code, None)` deterministically in priority order `(so_due_date, build_date, so_id, plan_line_id)` with zero double-counting.
    3. Compute `usable_now_i = used_reserved + used_free`. (If no snapshot exists $\le \text{as\_of}$, `can_build_today` is reported as `Unknown`, never `0`.)
    4. For any remaining shortfall, allocate open PO lines for `(rm_code, so_id)` (then unallocated PO lines):
       - **In-IQC receipts** (no quality check $< \text{as\_of}$): `0%` usable today; for future build dates, weighted by conditional IQC clearance probability $\times$ shrunk vendor pass rate.
       - **Unreceived PO quantity** (`qty - total_received`): weighted by conditional empirical delivery probability $P(\text{usable by build\_date} \mid \text{as\_of}, \text{stage})$ $\times$ shrunk vendor pass rate.
  - **Three Output Numbers**:
    1. **Can build today**: $\min_i \lfloor \text{usable\_now}_i / \text{qty\_per\_fg}_i \rfloor$ (capped at `planned_qty`), using physical quality-passed stock only.
    2. **Expected by build date**: $\min_i \lfloor (\text{usable\_now}_i + \text{incoming\_expected}_i) / \text{qty\_per\_fg}_i \rfloor$ (capped at `planned_qty`).
    3. **Monte Carlo range (P10–P90)**: `500` vectorized NumPy seeded trials (`seed = 42`) drawing one shared PO-level truck arrival delay per `po_id` (modeling same-truck correlation across multiple RM lines on the same PO).

---

## Parameter Table

| Parameter | Value (v1 / v2) | Why it matters | How calculated & data used |
|---|---|---|---|
| `k_shrink` (Empirical Bayes prior weight) | `10` deliveries | Prevents small-sample vendors (1–3 deliveries) from looking 100% reliable or 0% reliable | Blend weight $w = n_v / (n_v + 10)$ between vendor delay CDF and lane (`Domestic` / `Import`) delay CDF strictly `< as_of` |
| `alpha_iqc_prior` (Quality pass-rate prior) | `500` units | Stabilizes IQC rejection rates on low-volume vendors | Beta-Binomial shrinkage $(\text{passed} + 500 \cdot \bar{p}_{\text{global}}) / (\text{checked} + 500)$ strictly `< as_of` |
| `min_tail_samples` | `5` receipts | Avoids noisy $P \to 1$ jumps when conditioning on extreme overdue PO age | Minimum conditional tail count (`delay >= elapsed_overdue`) before falling back to smooth exponential tail hazard |
| `stale_hazard_per_day` | `0.08 / day` | Models remaining arrival hazard when a PO is older than most historical delays | $(1 - e^{-0.08 \cdot \text{horizon}})$ when empirical tail $< 5$ |
| `stale_overdue_decay` | `0.035` (v1) / `0.02` (v2) | Penalizes chronic stalled POs 20+ days past promise relative to fresh POs | $e^{-\lambda \cdot \max(0, \text{elapsed\_overdue} - \text{lane\_p75})}$ |
| `unapproved_approval_lag_days` | `2` days | Draft POs have not entered supplier lead-time clock yet | Shifts `promised_date` by `+2d` when `approved_at` is empty or $\ge \text{as\_of}$ |
| `unapproved_conversion` | `0.45` (v1) / `0.65` (v2) | Unapproved POs may stall or wait for purchase head sign-off | Multiplier on delivery probability for draft POs (calibrated out-of-sample on October) |
| `partly_received_boost` | `1.10` (cap `0.98`) | Partial receipts confirm vendor is actively shipping | Conditional multiplier when $0 < \text{received} < \text{qty}$ before `as_of` |
| `default_iqc_lag_days` | `2` days | Receipts in dock waiting for IQC cannot be built today, but clear within ~0–3 days | Empirical conditional CDF of `(checked_at.date() - grn_date)` (median `2d`, p90 `3d`) |
| `kanban_weekly_replenishment` | `0 POs` & $\ge 1{,}000$ free stock | 10 C-class consumables (screws, labels, tape, manuals, etc.) have 0 POs and 20k–60k weekly VMI snapshots | Today (`can_build_today`) obeys physical snapshot cap; future weeks refresh to baseline bin per ISO week |
| `snapshot_ledger_fallback` | `rm not in snap_rms` | 3 active RMs (`RM-BKP-60`, `RM-ICH-0001`, `RM-MTB-75`) are missing from all snapshots | Uses audited `QC-passed receipts - actual builds` before `as_of`, visibly flagged in Data Trust Center |
| `prob_calibration_gamma` | `1.0` (v1) / `0.85` (v2) | Adjusts tail sharpness out-of-sample across multi-part min-bottleneck aggregation | Fitted strictly on prior completed month(s) (Oct for Nov; Oct+Nov for Dec) |
| `mc_runs` / `mc_seed` | `500` / `42` | Reproducible P10–P90 portfolio range with same-PO truck correlation (vectorized in NumPy) | Shared PO-level draw per trial across all lines sharing a `po_id` (verified equal across repeated calls) |
| `safe_to_promise_threshold` | `0.90` (`90%`, horizon `0..90d`) | Reports earliest date each sales order reaches `>=90%` probability of 100% parts availability | Uses independent seeded Bernoulli IQC clearance mask (`mc_seed + 101`) per PO trial across days `0..90` |
| `allocation_policy` | `earliest_due_date` (compare `highest_value_first`) | Deterministic free-stock sharing rule with zero double-counting | Compares readiness & INR risk under `earliest_due_date` vs `highest_value_first` via `/api/allocation-compare` |
| `chase_ranking_score` | $\text{INR}_{\text{unlocked}} \times \text{urgency} \times \text{recoverability}$ | Prioritizes fast, high-value, near-term blockers over slow or low-impact issues | Incremental counterfactual delta on affected lines/parts (verified equal to full re-run in `test_counterfactual_incremental_equals_full_rerun`); recoverability: Clear IQC `0.95`, Approve PO `0.90`, Approve BOM `0.85`, Chase Vendor `0.70`, Raise PO `0.50`; action Confidence (`High`/`Medium`/`Low`) derived strictly from pre-`as_of` vendor history count + recoverability |

*Cache & engine parameter version: `PARAMS_VERSION = "v2.5"`.*

---

## Parameters Tried and Dropped (and Why)

1. **Independent per-line PO draws in Monte Carlo**: Replaced with **PO-level correlated truck draws**, because parts on the same PO ride on the same truck; independent draws artificially narrowed the P10–P90 spread on multi-line POs.
2. **Gate-date override on receipts (`gate_date < as_of` when `grn_date >= as_of`)**: Dropped because 84 pre-Nov-1 gate arrivals had `grn_date >= 2026-11-01`. Reading them would violate strict `as_of` leakage invariants on `receipts.grn_date`. Documented as an operational improvement opportunity ("pre-GRN gate-entry visibility").
3. **Treating all free stock as non-replenishing across the full month**: Dropped after back-testing proved the 10 zero-PO consumables (`RM-SCR-0408`, etc.) are weekly VMI/Kanban stock (20k–60k every Monday), which otherwise starved 75% of the factory after day 3 and raised a fake `Raise PO RM-SCR-0408` alert.
4. **Deduplicating `production_actuals` on `(build_date, so_id, fg_code)`**: Dropped after verifying 0 cases exceed `sales_order_lines.qty`; those 39 repeated keys are legitimate multi-batch/shift builds.
