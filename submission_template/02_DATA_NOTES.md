# Data Notes & Quality Audit (`02_DATA_NOTES.md`)
*Updated: 20 Dec 2026*

Every data anomaly discovered during our audit of `data/tables/*.csv` (14 tables) and `data/bonus/value_chain_inbox.csv` (518 rows) is documented below, surfaced visibly in the **Data Trust Center**, and reflected in the headline Data Confidence badge.

## 1. Duplicates vs. Legitimate Multi-Batch Records

| Table | Finding | Count | Example Rows | Handling & Score Impact |
|---|---|---:|---|---|
| `purchase_order_lines.csv` | Exact primary-key duplicates (`po_line_id`) | **5** extra rows (`2,164 -> 2,159`) | `PO-4184-1`, `PO-4206-1`, `PO-4250-1`, `PO-4258-1`, `PO-4266-1` (all byte-identical) | Deduplicated at ingest on `po_line_id`. Restores 100% agreement between `qty_received` and `sum(receipts.qty)` (`0` mismatches post-dedup) and prevents inflating PO supply by `2,210` RM units. |
| `production_actuals.csv` | Repeated `(build_date, so_id, fg_code)` keys | **39** keys (`103` extra rows; `29` identical qty pairs, `10` differing qty) | `2026-12-14, SO-155, CH-90-AS`: `100 + 100 = 200` (`SO qty = 200`); `2026-10-15, SO-101, CH-60-BB`: 8 batches summing to `930 <= 1,200` | **Preserved all 325 rows.** Cross-checking every `(so_id, fg_code)` against `sales_order_lines.qty` and `production_plan` proves **0** cases exceed planned/SO qty. They are legitimate multiple builds/shifts, not duplicates. |

## 2. Missing Values & Unrepresented Stock

| Table | Finding | Count | Example / Details | Handling & Score Impact |
|---|---|---:|---|---|
| `inventory_snapshots.csv` | Active BOM raw materials completely absent from all 12 snapshots | **3** active RMs (+2 pending BOM RMs) out of 73 RMs | `RM-BKP-60`, `RM-ICH-0001`, `RM-MTB-75` (plus pending `RM-BUR-BR`, `RM-GLS-90CV`) | Never silently turned into `0`! Derived from audited `QC-passed receipts - actual builds` before `as_of` (`27,414` usable units on Dec 15) and flagged in Data Trust Center. |
| `sales_order_lines.csv` & `value_chain_inbox.csv` | Planned `(so_id, fg_code)` missing from `sales_order_lines` | **4** Dec plan lines (`800` units) & **12** blank `value_at_risk` inbox rows | `(SO-128, CH-60-BB)` planned Dec 21–24; `sales_order_lines` only lists `(SO-128, CH-75-AB)` | Price and INR value at risk shown as **`Unknown`** (never `0`). Lowers Data Confidence badge. |
| `purchase_orders.csv` | Empty `approved_at` (`status = draft`) | **65 / 1,558** POs (`85` open PO lines) | `PO-4785`, `PO-5247` | Treated as **unapproved** (not an error): penalized by approval lag + conversion factor, and surfaced as `Approve PO` chase actions. |
| `receipts.csv` | Receipts with no `quality_checks` row | **24 / 2,196** receipts (max `grn_date = 2026-12-14`) | `GRN-01173`, `GRN-01464`, `GRN-01813` | Held as `"waiting for quality"` (`0%` usable today; IQC-lag + pass-rate adjusted for future builds). |
| `receipts.csv` | Empty `gate_date` | **346 / 2,196** rows | `GRN-00001` | Marked as `Unknown` gate arrival; lead-time uses `max(grn_date, checked_at.date())`. |
| `inventory_snapshots.csv` | Weekly Monday snapshots + 15 Dec (`so_id` empty = free stock) | **120 / 14,512** free-stock rows across **10** zero-PO RMs | `RM-SCR-0408`, `RM-LBL-0001`, `RM-MAN-0001`, etc. (`20k–60k` weekly) | Today's `can_build_today` enforces physical snapshot cap without double-counting; future weeks model weekly VMI/Kanban replenishment. When `as_of < 2026-10-05`, stock is `Unknown`. |
| `value_chain_inbox.csv` | Missing `vendor` & `po_id` | **105 / 518** rows | `77` `PO not raised` + `28` `BOM not approved` | Displayed as `Not yet raised` / `Not yet assigned`. |

## 3. Referential, Status, & Date Anomalies

| Issue | Count | Examples | Handling |
|---|---:|---|---|
| **Cancelled SO in Plan & Inbox** | **3** Dec plan lines (`300` u), **12** inbox rows | `SO-113` (`status = cancelled` in `sales_orders.csv`, yet scheduled Dec 28–30) | Kept in plan totals so `month = days = orders = products` reconciles strictly; flagged visibly as `Cancelled SO in plan` and separated in Plan Integrity (`active_so_score_pct`). |
| **Pending BOM lines** | **32 / 285** lines across **2** FGs | `CH-90-BC` (`19` lines), `HB-4B-BR` (`13` lines) | Only `approved` BOM lines usable; pending BOM blocks builds at `0` with `Approve BOM` chase action (NPD Head). |
| **Unapproved POs with receipts** | **7** PO lines | Draft POs (`approved_at` empty) that already have receipts | Flagged in Data Trust Center as an ERP approval-bypass audit exception. |
| **Out-of-order dates** | **6** `grn < gate`, **1** `qc < gate` (`GRN-02146`), **2** `so due < created` (`SO-145`, `SO-184`), **350** `build_date > so_due_date` | `GRN-00708` (`gate 10-16, grn 10-15`), `SO-145` (`created 09-07, due 08-29`) | Clamped `usable_date = max(grn_date, checked_at.date())` to prevent negative durations; logged transparently. |
| **Over-received PO lines** | **7** lines (`+1` unit each) | `PO-4421-1` (`255` ordered, `256` received) | Clamped `outstanding = max(0, qty - passed)` to prevent negative supply. |
| **Plan Deferrals & Carryover** | **41** Jan lines (`4,350` u) due $\le$ Dec 31; **40** Dec lines (`4,150` u) due $<$ Dec 1 | `SO-168`, `SO-172`, `SO-176` pushed to `2027-01 draft v1` | Reported vs Honest Score in Plan Integrity (`31.69%` reported vs `27.03%` honest). |
| **Multi-currency billing** | `INR` 1,160 · `USD` 202 · `CNY` 196 | `PO-4002` (`CNY`, `unit_price` in INR) | `unit_price` kept strictly in INR; `currency` displayed as billing context only. |

## 4. Inbox Exposure Deduplication & Zero-History Vendors (Data Honesty Audit)

- **Value Chain Inbox double-counting (`Rs 179.72 Cr` vs `Rs 34.80 Cr`)**: `value_chain_inbox.csv` contains **518 RM-stage alert rows** spanning both `2026-12` and `2027-01`, where the same blocked `(so_id, fg_code, build_date)` line repeats its full sales order line value across every missing BOM part (`test_inbox_value_not_double_counted_across_parts` verifies zero double-counting). Deduplicating by `(so_id, fg_code, build_date)` gives **99 unique plan lines** totaling **`Rs 34.80 Cr`** (`Rs 14.83 Cr` in `2026-12` + `Rs 19.97 Cr` in `2027-01`), closely reconciling against the live December engine risk (`Rs 15.45 Cr` as of `2026-12-15`).
- **Zero-delivery suppliers (`n_deliveries == 0`)**: Vendors with zero historical GRNs/IQC checks show **`"No history"`** (API `None`) for median delay, P90 delay, received-on-time (`grn_date <= promised_date`), usable-on-time (`usable_date <= promised_date`), and quality pass rate (`test_suppliers_zero_deliveries_honest_none`), while the separate **`"Assumed (Lane Avg)"`** column surfaces the lane fallback used by the risk model.
- **Row counts**: the pack's text says 2,205 deliveries and 2,181 quality checks; the CSV files contain 2,196 and 2,172 (9 fewer each). The app uses the files.
