# Back-Test & Out-of-Sample Calibration Report (`03_BACKTEST.md`)

All back-tests enforce strict zero-leakage at the SQL repository layer (`AsOfRepository`): no purchase order, approval, receipt, quality check, actual build, or inventory snapshot after `as_of` is visible to the model (`< as_of` for events, `<= as_of` for morning snapshots). Automated unit tests in `backend/tests/test_ingest_and_leakage.py` enforce this boundary.

---

## 1. Test 1 — November Final Plan (`as_of = 2026-11-01` vs. Nov 1–30 Actuals)

- **Scope**: All `208` lines (`21,800` planned units) in `2026-11 final`.
- **Actuals (`production_actuals`, 1–30 Nov)**: `14,670` total units built in November, comprising **`11,770` units (`53.99%`)** against November plan lines (line-capped) plus `2,900` catch-up units for October carryover orders.
- **Out-of-sample Calibration (`v2`)**: Fitted **strictly on October (`as_of = 2026-10-05` vs Oct actuals)** — never tuned on November (`gamma = 0.85`, `unapproved_conversion = 0.65`, `stale_overdue_decay = 0.02`).

| Model | Predicted % (Units) | Actual % (Units) | Month Bias | Line MAE | Order Wt MAE | Product MAE | Day MAE |
|---|---:|---:|---:|---:|---:|---:|---:|
| **v0** (Baseline Coverage: stock + 100% on-time approved POs) | 55.06% (12,003) | 53.99% (11,770) | +1.07 pts | 41.70 pts | 36.86 pts | 33.62 pts | 20.54 pts |
| **v1** (Empirical Vendor/Lane Delay + Survival + IQC Risk) | 41.47% (9,040) | 53.99% (11,770) | -12.52 pts | **33.37 pts** | 30.15 pts | **21.96 pts** | 20.10 pts |
| **v2** (v1 + October-Only Out-of-Sample Calibration) | **47.60% (10,376)** | 53.99% (11,770) | **-6.39 pts** | 34.97 pts | **29.37 pts** | 23.43 pts | **18.80 pts** |

### Why v0's Aggregate Looks Close While Its Line Predictions Fail
- On `v0`, the month aggregate (`55.06%`) benefits purely from **cancelling errors**: `91` lines predicted at `0.2%` actually built **`47.5%`**, while `107` lines predicted at `99.2%` only built **`59.7%`**!
- By contrast, `v1` and `v2` cut **Line MAE from 41.70 to 33.37–34.97 pts**, **Order Weighted MAE from 36.86 to 29.37 pts**, and **Product MAE from 33.62 to 21.96–23.43 pts**.
- In the `80–100%` high-confidence bucket, `v1` predicted `97.6%` and achieved **`98.1%`** (`v2`: `97.5%` vs **`96.2%`**).

---

## 2. Test 2 — December First Half (`as_of = 2026-12-01` vs. Dec 1–14 Actuals)

- **Scope**: Dec 1–14 planned lines (`10,650` units; actuals end `2026-12-14`, so Dec 15–31 is not penalized for not having happened yet). Actuals against Dec 1–14 plan = **`3,470` units (`32.58%`)** (plus `2,330` Nov catch-up units).
- **Out-of-sample Calibration (`v2`)**: Fitted **strictly on October + November** (`gamma = 0.85`, `unapproved_conversion = 0.65`, `stale_overdue_decay = 0.02`).

| Model | Predicted % (Units) | Actual % (Units) | Month Bias | Line MAE | Order Wt MAE | Product MAE | Day MAE |
|---|---:|---:|---:|---:|---:|---:|---:|
| **v0** (Baseline Coverage) | 57.84% (6,160) | 32.58% (3,470) | +25.26 pts | 27.23 pts | 25.26 pts | 21.63 pts | 25.19 pts |
| **v1** (Empirical Risk Model) | 29.25% (3,115) | 32.58% (3,470) | -3.33 pts | **16.20 pts** | **13.14 pts** | **15.02 pts** | **6.45 pts** |
| **v2** (Oct+Nov Calibrated) | **33.27% (3,543)** | 32.58% (3,470) | **+0.69 pts** | 18.63 pts | 14.62 pts | 15.16 pts | 6.61 pts |

### Honest Assessment of What Improved vs. What Did Not
- Compared to `v0` (which optimistically assumed 100% on-time arrival for approved POs and over-predicted Dec 1–14 by **+25.26 pts**, `Day MAE 25.19 pts`), `v1` cut **Line MAE from 27.23 to 16.20 pts**, **Order Weighted MAE from 25.26 to 13.14 pts**, and **Day MAE from 25.19 to 6.45 pts**.
- Adding Oct+Nov calibration (`v2`) eliminated the monthly bias (`-3.33 -> +0.69 pts`) and calibrated the `60–80%` bucket (`68.4%` vs `70.0%`) and `80–100%` bucket (`97.2%` vs `95.1%`).
- However, `v2`'s `gamma = 0.85` slightly increased `Order Weighted MAE` (`13.14 -> 14.62 pts`) and `Line MAE` (`16.20 -> 18.63 pts`) on Dec 1–14 compared to uncalibrated `v1`, because sharpening mid-range probabilities helped November's full-month catch-up but slightly over-predicted a few early-December stalled orders (`SO-149`, `SO-173`).

---

## 3. Failure Analysis — What Back-Testing Caught & Fixed

1. **Snapshot Omission Trap (`RM-BKP-60`, `RM-ICH-0001`, `RM-MTB-75`)**: Early back-test runs on Nov 1 yielded `1.56%` readiness! Auditing the worst misses (`SO-134`, `SO-136`, `SO-139`) revealed 3 active BOM materials had **zero rows in `inventory_snapshots.csv`** even though `25,121` QC-passed units had already been received! Adding the transparent GRN/QC-ledger fallback recovered +25–40 pts of real accuracy.
2. **Kanban Consumables (`RM-SCR-0408` & 9 others)**: Initial runs drained the weekly screw bin after day 3 of November, falsely blocking 75% of the month. Verifying `0` POs and `20k–60k` weekly Monday snapshots across all 12 snapshots led to weekly Kanban replenishment for future builds.
3. **6-Day Snapshot Gap on `2026-11-01` (`2026-10-26` snapshot)**: `103` receipts passed QC between `2026-10-26` and `2026-10-31`, which were subtracted from open POs without yet appearing in `2026-10-26` stock. Rolling forward QC-passed receipts minus builds inside `[snapshot_date, as_of)` fixed this gap without any future leakage.
4. **Remaining Unexplained Variance (~6–12 pts)**: Even with clean stock and supplier models, orders like `SO-145` (`pred 71.8%, actual 7.0%`) and `SO-143` (`pred 67.5%, actual 0%`) were held on the shop floor for line-sequencing/capacity priorities not captured in material tables, while `SO-144` and `SO-128` (`gate_date = 2026-10-26`, `grn_date = 2026-11-03`) benefited from trucks already waiting at the factory gate before `as_of` (84 deliveries in Nov 1) and expedited recovery.
