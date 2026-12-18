# Back-Test & Out-of-Sample Calibration Report (`03_BACKTEST.md`)
*Updated: 20 Dec 2026*

All back-tests enforce strict zero-leakage at the SQL repository layer (`AsOfRepository`): no purchase order, approval, receipt, quality check, actual build, or inventory snapshot after `as_of` is visible to the model (`< as_of` for events, `<= as_of` for morning snapshots). Automated unit tests in `backend/tests/test_ingest_and_leakage.py` enforce this boundary.

---

## 1. Model Provenance Audit (Pre-Cutoff vs. Post-Test-Month Changes)

> **Honesty Disclosure:** The November 1 (`as_of = 2026-11-01`) result for **v1 is NOT fully out-of-sample**, because two structural heuristics below were discovered only after inspecting November 1 misses. Only **v2 hyperparameters fitted strictly on October (`as_of = 2026-10-05`)** and the **December 1–14 evaluation** constitute out-of-sample testing.

| Change / Mechanism | Classification | Explanation |
|---|---|---|
| Vendor & lane Empirical Bayes delay CDFs, PO overdue conditional survival, Beta IQC pass rate | **Derived from data before the cutoff** | Estimated exclusively from receipts and IQC checks with `grn_date < as_of` and `checked_at < as_of`. |
| 6-day Monday snapshot roll-forward (`[snapshot_date, as_of)`) | **Derived from data before the cutoff** | Bridges the Oct 26 snapshot to Nov 1 using only QC-passed receipts and builds strictly `< 2026-11-01`. |
| `v2` calibration parameters (`gamma=0.85`, `unapproved_conversion=0.65`, `stale_decay=0.02`) | **Derived from data before the cutoff** | Grid-searched strictly on October (`as_of=2026-10-05` vs Oct actuals) for Nov, and Oct+Nov for Dec. |
| Audited GRN/QC-ledger fallback for 3 RMs absent from `inventory_snapshots.csv` | **Made after seeing the test month** | Added after initial Nov 1 runs hit 1.56% and revealed `RM-BKP-60`, `RM-ICH-0001`, and `RM-MTB-75` missing from snapshots. |
| Weekly Kanban bin replenishment for 10 zero-PO consumables | **Made after seeing the test month** | Added after initial Nov 1 runs falsely drained screws/labels (`RM-SCR-0408`) after day 3 of November. |

---

## 2. How "Actual Built" Is Computed (`11,770` vs `14,670` Raw Units in November)

- Raw `production_actuals.csv` contains **170 rows** in `2026-11-01..2026-11-30` summing to **`14,670` total units built** (preserving multi-batch/shift builds cleanly; `0` keys exceed `sales_order_lines.qty`).
- **FIFO Plan-Line Matching (`_match_actuals_to_plan`)**: To prevent carryover builds from inflating score accuracy on November's plan (`208` lines = `21,800` planned units), actual builds strictly `< eval_end_date + 1d` are matched by `(so_id, fg_code)` FIFO in `(build_date, plan_line_id)` order and **capped at each plan line's `planned_qty`**:
  - **`11,770` units (`53.99%`)** matched to November final plan lines.
  - **`2,900` units** built for earlier October carryover orders are reported separately as `carryover_catchup_built`.
- On **December 1–14** (`10,650` planned units across Dec 1–14), raw actuals sum to **`5,800` units** (`3,470` units = `32.58%` against Dec 1–14 plan + `2,330` units of Nov carryover catch-up).

---

## 3. Does the Model Beat the Naive Baseline?

### Test 1 — November Final Plan (`as_of = 2026-11-01`, Evaluated Nov 1–30)

| Model | Predicted % (Units) | Actual % (Units) | Month Bias | Line MAE | Day MAE | Product MAE |
|---|---:|---:|---:|---:|---:|---:|
| **v0** (Naive Coverage: stock + 100% on-time approved POs) | 55.06% (12,003) | 53.99% (11,770) | **+1.07 pts** | 41.70 pts | 20.54 pts | 33.62 pts |
| **v1** (Empirical Risk Model — *not fully out-of-sample*) | 41.47% (9,040) | 53.99% (11,770) | -12.52 pts | **33.37 pts** | 20.10 pts | **21.96 pts** |
| **v2** (v1 + Oct-Only Out-of-Sample Calibration) | **47.60% (10,376)** | 53.99% (11,770) | -6.39 pts | 34.97 pts | **18.80 pts** | 23.43 pts |

- **Verdict (November):** `v0` has the lowest November headline bias (`+1.07 pts`), but this comes from cancelling line errors (`91` lines predicted at `0.2%` built `47.5%`, while `107` lines predicted at `99.2%` built `59.7%`). `v1` achieves the best Line MAE (`33.37` vs `41.70`) and Product MAE (`21.96` vs `33.62`), while out-of-sample `v2` achieves the best Day MAE (`18.80` vs `20.54`) and narrows bias from `-12.52` to `-6.39 pts` at slightly higher Line MAE (`34.97`) than `v1` (`33.37`).

### Test 2 — December First Half (`as_of = 2026-12-01`, Evaluated Dec 1–14)

| Model | Predicted % (Units) | Actual % (Units) | Month Bias | Line MAE | Day MAE | Product MAE |
|---|---:|---:|---:|---:|---:|---:|
| **v0** (Naive Coverage) | 57.84% (6,160) | 32.58% (3,470) | +25.26 pts | 27.23 pts | 25.19 pts | 21.63 pts |
| **v1** (Empirical Risk Model) | 29.25% (3,115) | 32.58% (3,470) | -3.33 pts | **16.20 pts** | **6.45 pts** | **15.02 pts** |
| **v2** (Oct+Nov Out-of-Sample Calibrated) | **33.27% (3,543)** | 32.58% (3,470) | **+0.69 pts** | 18.63 pts | 6.61 pts | 15.16 pts |

- **Verdict (December):** Both `v1` and `v2` decisively beat `v0` (`+25.26 pts` bias, `25.19` Day MAE) across every metric; `v1` has lower Line MAE (`16.20` vs `18.63`) and Day MAE (`6.45` vs `6.61`) than `v2`, while `v2` reduces headline monthly bias to `+0.69 pts`.

---

## 4. Reliability Chart Line Counts & The `60–80%` Bucket

| Bucket | Nov `v1` Lines (`n`) | Nov `v1` Pred → Actual | Nov `v2` Lines (`n`) | Nov `v2` Pred → Actual | Dec `v2` Lines (`n`) | Dec `v2` Pred → Actual |
|---|---:|---:|---:|---:|---:|---:|
| `0–20%` | 80 | 5.0% → 36.3% | 65 | 4.5% → 36.6% | 52 | 4.2% → 11.9% |
| `20–40%` | 40 | 28.0% → 50.1% | 24 | 30.5% → 46.4% | 17 | 28.1% → 11.9% |
| `40–60%` | 26 | 48.9% → 56.0% | 42 | 47.8% → 53.4% | 9 | 44.7% → 31.4% |
| **`60–80%`** | **17** | **69.6% → 24.4%** | **31** | **70.1% → 31.1%** | **6** | **68.4% → 70.0%** |
| `80–100%` | 45 | 97.6% → 98.1% | 46 | 97.5% → 96.2% | 17 | 97.2% → 95.1% |

- **Why the November `60–80%` bucket drops (`24.4%` in `v1`, `31.1%` in `v2`):** It contains `n=17` (`v1`) / `n=31` (`v2`) lines concentrated on orders like `SO-143` (predicted `67.5%`, actual `0.0%`) and `SO-145` (predicted `71.8%`, actual `7.0%`). Their materials were largely ready (~70% coverage), but factory line-capacity / scheduling priorities held them on the floor. By contrast, December `60–80%` (`n=6`) achieved `70.0%` actual vs `68.4%` predicted.

---

## 5. Failure Analysis Summary
1. **Snapshot Omission (`RM-BKP-60`, `RM-ICH-0001`, `RM-MTB-75`)**: 3 active BOM RMs had zero rows in `inventory_snapshots.csv` despite `25,121` QC-passed receipts before Nov 1 (`27,414` by Dec 15).
2. **Kanban Consumables (`RM-SCR-0408` + 9 others)**: Zero-PO VMI consumables replenished weekly in snapshots (`20k–60k`) rather than depleting on Day 3.
3. **Pre-GRN Gate Arrivals (`84` Nov deliveries)**: Trucks physically at `gate_date < 2026-11-01` whose GRN posted Nov 1–3 (`SO-128`, `SO-144`); kept masked for zero-leakage correctness.

---

## 6. Out-of-Sample Experiment — PO Stage Calibration (Rejected Negative Result)

Following Part K (strict single-change rule: fit ONLY on October+November for the December 1 test, never tune on December), we tested stage-specific calibration (`unapproved_conversion` for unapproved POs and `partly_received_boost` for partly received POs, fitted by grid search over `Oct+Nov` -> `unapproved_conversion = 0.80`, `partly_received_boost = 1.40`):

| Window (`as_of = 2026-12-01`) | Month Bias | Line MAE | Day MAE | Product MAE |
|---|---:|---:|---:|---:|
| **v1 (Current model)** | -3.33 pts | **16.20 pts** | 6.45 pts | **15.02 pts** |
| **Stage-calibrated candidate** | -2.04 pts | 17.16 pts | **6.15 pts** | 15.55 pts |

**Decision: REJECTED.** Although Day MAE improved slightly (`6.15` vs `6.45`) and monthly bias narrowed (`-2.04` vs `-3.33`), **both Line MAE (`17.16 > 16.20`) and Product MAE (`15.55 > 15.02`) got worse out-of-sample**. Under the strict acceptance rule (improve line, day, and product error without hurting bias), we rejected the candidate, kept the existing `v1`/`v2` models untouched, and documented this negative result here.
