# Demo Cheatsheet — Destila Factory Readiness Intelligence

> **Repo-only presenter reference** (not included in the submission folder).
> Date: `20 Dec 2026` · App default state: `as_of=2026-12-15`, `plan=2026-12` (`http://localhost:8080`).
> Every figure below was read directly from the live Docker API (`v1.1.1`, `PARAMS_VERSION=v2.7`).

---

## 1. Headline Numbers (`as_of=2026-12-15`, `plan=2026-12`)

- **API call**: `GET /api/dashboard?as_of=2026-12-15&month=2026-12`
- **Headline sentence**:
  > *"About 32% of 2026-12's plan (likely range 28–35%) can be built on time. This month's plan: Rs 15.45 Cr of customer orders at risk (excludes orders with Unknown price)."*
- **Can build today**: **`19.31%`** (`4,877 / 25,250` units — physical, quality-passed stock only)
- **Expected by build date**: **`31.69%`** (`8,001 / 25,250` units)
- **Likely range**: **`28.07% – 34.94%`** (`7,086.7 – 8,823.4` units, fixed-seed 500-draw Monte Carlo)
- **Value at risk (this month's plan)**: **`Rs 15.45 Cr`** (`Rs 154,520,226.04` out of `Rs 229,792,429.50` planned value; `800` units have `Unknown` price and are excluded rather than treated as `0`)
- **Reported vs deferred score (`plan_integrity`)**:
  - **Reported score**: **`31.69%`** (on `25,250` planned units in `2026-12`)
  - **Score if deferred orders are counted (Honest score)**: **`27.03%`** (`4,350` units / `41` lines with due dates on or before `2026-12-31` were moved into `2027-01`)
  - **Carried-over lines inside December**: `4,150` units (`40` lines); `2,330` catch-up units built
  - **Cancelled SO lines**: `300` units (`3` lines); active-SO score `32.07%`
- **Monday Readiness Trend**:
  - **API call**: `GET /api/readiness/trend?as_of=2026-12-15&month=2026-12`
  - `07 Dec`: **`28.61%`** (`7,224` units) → `14 Dec`: **`31.64%`** (`7,988` units) → `15 Dec` (selected): **`31.69%`** (`8,001` units)

---

## 2. Top 3 Chase Actions

- **API call**: `GET /api/actions?as_of=2026-12-15&month=2026-12&limit=5`

| Rank | Action | PO / Part / Vendor | Owner | Units Unlocked | Value Unlocked | Readiness Pts | Confidence |
|---:|---|---|---|---:|---:|---:|---|
| 1 | Approve PO | `PO-4785` · `RM-MTR-BLDC` · Pearl River Motor Works | **Manish Gupta** (Purchase head) | `+926` | `Rs 1.20 Cr` (`11,993,353.84`) | `+3.67 pts` | **High** |
| 2 | Chase Vendor | `PO-4804` · `RM-MTB-90` · Patel Precision Parts | **Arjun Bhatia** (Buyer) | `+538` | `Rs 69.39 L` (`6,939,172.42`) | `+2.13 pts` | **Medium** |
| 3 | Chase Vendor | `PO-5531` · `RM-VLV-0001` · Kaveri Gas Valves | **Kavya Nair** (Buyer) | `+446` | `Rs 52.27 L` (`5,226,803.34`) | `+1.77 pts` | **Medium** |

---

## 3. Drill-Down Path to Supplier (`5` Clicks from Drill-Down Tab)

- Click path (verified by Playwright `smoke.mjs` & `verify_demo_state.mjs`):
  1. **Click 1 (`Month → Day`)**: Select **`2026-12-16`**
  2. **Click 2 (`Day → Order`)**: Click **`SO-147`**
  3. **Click 3 (`Order → Product`)**: Click **`HB-4B-GB`** (shows Safe-to-Promise date)
  4. **Click 4 (`Product → Part`)**: Click **`RM-IGN-0001`**
  5. **Click 5 (`Part → PO & Supplier`)**: Click **`PO-4013`** → lands on **`PO-4013 · Vishwas Electronics (Domestic route)`** with the Same-Truck Delivery Evidence panel.

---

## 4. What-If Example (`PO-4785` — Both Modes Verified Live)

- **Best case — matches What to Chase (`POST /api/simulate` with `expedite_po_ids`)**:
  ```json
  { "as_of": "2026-12-15", "month": "2026-12", "expedite_po_ids": ["PO-4785"] }
  ```
  - **Before**: **`31.69%`** (`8,001.0` units) → **After**: **`35.35%`** (`8,927.0` units) → **Delta**: **`+926.0` units**, **`+3.67 pts`** (computed from unrounded values on both `/api/actions` and `/api/simulate`), **`-Rs 1.20 Cr`** (`-11,993,353.84`) value at risk.
  - Clicking **Simulate** on any row in What to Chase now pre-selects **Expedite PO** so both screens show the identical `+926` unit and `+3.67 pt` unlock.
- **Approval only — supplier delay risk still applies (`POST /api/simulate` with `approve_po_ids`)**:
  ```json
  { "as_of": "2026-12-15", "month": "2026-12", "approve_po_ids": ["PO-4785"] }
  ```
  - **Before**: **`31.69%`** (`8,001.0` units) → **After**: **`32.08%`** (`8,101.0` units) → **Delta**: **`+100.0` units**, **`+0.39 pts`**, **`-Rs 12.94 L`** (`-1,293,755.60`) value at risk.
- **Mark arrived & quality passed today (`POST /api/simulate` with `mark_po_arrived`)**:
  - **Before**: **`31.69%`** (`8,001.0` units) → **After**: **`35.47%`** (`8,955.0` units) → **Delta**: **`+954.0` units**, **`+3.78 pts`**, **`-Rs 1.24 Cr`** (`-12,356,234.46`) value at risk.
  - *Assumption from code (`readiness.py` & `chase.py`): `expedite_po_ids` treats the allocated unreceived share as arriving on time at the vendor's shrunk quality pass rate; `approve_po_ids` flips `is_approved = True` only and still applies `p_po_line_usable_by(...)` delay probability; `mark_po_arrived` releases the full remaining PO qty (`pol.qty - passed_qty`) into shared stock today.*

---

## 5. Value Chain Inbox (`518` rows, export date `15 Dec 2026`)

- **API calls**:
  - CEO view: `GET /api/inbox?as_of=2026-12-15&limit=5`
  - Buyer `My work` example: `GET /api/inbox?as_of=2026-12-15&owner=Kavya%20Nair&limit=5`
- **Deduplicated exposure**: `Rs 34.80 Cr` (`347,967,769`) unique across all months (`Rs 14.83 Cr` / `148,276,235` inside December; naive un-deduplicated row sum is `Rs 179.72 Cr` / `1,797,181,034`).
- **CEO View — Top Customer**: **Kitchenworks Distributors** (`Rs 9.36 Cr` / `93,594,463`)
  - Runner-up: Homeline Retail (`Rs 6.93 Cr`), UrbanNest Interiors (`Rs 5.82 Cr`)
- **CEO View — Top Owner**: **Kavya Nair** (`Rs 26.86 Cr` / `268,564,524`, `98` rows)
  - Runner-up: Rohan Mehta (`Rs 24.37 Cr`, `137` rows), Arjun Bhatia (`Rs 24.15 Cr`, `119` rows)
- **Buyer `My work` example (`Kavya Nair`)**: `98` open rows. Top Critical items:
  1. `SO-147` · `HB-4B-GB` · `RM-IGN-0001` (`PO-5427`, Vishwas Electronics, `PO raised (with supplier)`, `13d`, `Rs 11.83 L`)
  2. `SO-151` · `CH-75-AS` · `RM-BDY-75S` (`PO-4627`, Shakti Sheet Metal, `Received short`, `68d`, `Rs 4.22 L`)
  3. `SO-151` · `CH-75-AS` · `RM-MTR-AC` (`PO-4667`, Kiran Electricals, `Received short`, `66d`, `Rs 4.22 L`)

---

## 6. January Start Now (`as_of=2026-12-15`, `plan=2027-01`)

- **API call**: `GET /api/start-now?as_of=2026-12-15&month=2027-01`
- **Totals**: **`31`** parts requiring PO placement or approval now (**`31` overdue**)
- **Top 3 parts**:
  1. **`RM-GLS-60B`** (Toughened glass 60cm black, no PO, Eastline Glass Co., **Rohan Mehta**) — Order by **`2026-11-07`** (**`38d` overdue**), `74d` lead time (`9 in 10 max from 83 deliveries`), value unlocked **`Rs 66.38 L`** (`6,637,682.02`)
  2. **`RM-BAF-75`** (Baffle filter 75cm, no PO, Apex Filters, **Kavya Nair**) — Order by **`2026-11-20`** (**`25d` overdue**), `46d` lead time (`9 in 10 max from 138 deliveries`), value unlocked **`Rs 40.18 L`** (`4,017,883.36`)
  3. **`RM-RMT-0001`** (Remote control, draft `PO-5336`, Lumio Components, **Manish Gupta**) — Order by **`2026-11-24`** (**`21d` overdue**), `60d` lead time (`9 in 10 max from 89 deliveries`), value unlocked **`Rs 35.38 L`** (`3,537,888.66`)

---

## 7. Back-Test Figures (`Nov 1` and `Dec 1`)

- **API call**: `GET /api/backtest?as_of=2026-12-15`

| Test Window | Model | Predicted | Actual | Headline Bias | Line MAE | Day MAE | Product MAE |
|---|---|---:|---:|---:|---:|---:|---:|
| **Nov 1 (`2026-11`, `21,800` plan / `11,770` actual)** | v0 (Baseline Coverage) | `55.06%` | `53.99%` | `+1.07 pts` | `41.70` | `20.54` | `33.62` |
| **Nov 1** | v1 (Empirical Risk Model) | `41.47%` | `53.99%` | `-12.52 pts` | `33.37` | `20.10` | `21.96` |
| **Nov 1** | v2 (Calibrated on Oct only) | **`47.60%`** | `53.99%` | **`-6.39 pts`** | `34.97` | **`18.80`** | `23.43` |
| **Dec 1 partial (`10,650` plan / `3,470` actual)** | v0 (Baseline Coverage) | `57.84%` | `32.58%` | `+25.26 pts` | `27.23` | `25.19` | `21.63` |
| **Dec 1 partial** | v1 (Empirical Risk Model) | **`29.25%`** | `32.58%` | **`-3.33 pts`** | **`16.20`** | **`6.45`** | **`15.02`** |
| **Dec 1 partial** | v2 (Calibrated on Oct+Nov) | `33.27%` | `32.58%` | `+0.69 pts` | `18.63` | `6.61` | `15.16` |

- **Data Trust Row Counts Check** (`GET /api/data-quality?as_of=2026-12-15`):
  > *"Row counts: the pack's text says 2,205 deliveries and 2,181 quality checks; the CSV files contain 2,196 and 2,172 (9 fewer each). The app uses the files."*

---

## 8. 5-Minute Video / Demo Timing Plan

| Time | Section | Screen / Action | Key Point to Say |
|---|---|---|---|
| `0:00–0:30` | Problem & Setup | Overview (Presenter Mode ON briefly, then OFF) | Two CEO questions: how much of Dec (`2026-12`) can we build on time, and what do we chase first with owners? |
| `0:30–1:15` | Overview & Plan Integrity | Overview (`as_of=2026-12-15`) | `31.69%` expected (`19.31%` today, range `28–35%`, `Rs 15.45 Cr` at risk); expand deferred orders (`41` lines / `4,350` units dropped reported `31.7%` vs `27.0%` honest); Monday trend `28.61% → 31.64% → 31.69%`. |
| `1:15–2:00` | Drill-Down to Supplier | Drill-Down (`5` clicks) | `2026-12-16` → Order → Product (Safe-to-Promise) → Part → `PO-4013` (`Vishwas Electronics`, Same-Truck Evidence). Every number matches Overview. |
| `2:00–2:45` | What to Chase & Call Sheet | What to Chase + Jan Start Now | Top 3: `PO-4785` (`Manish Gupta`, `+926` units, High conf.), `PO-4804` (`Arjun Bhatia`), `PO-5531` (`Kavya Nair`); Shared Blockers panel; quick glimpse of Jan Start Now (`31/31` overdue). |
| `2:45–3:30` | What-If Simulator | What-If (`PO-4785` approved) | Live before/after: `31.69% → 32.08%` (`+100` units, `-Rs 12.94 L` risk); explain conservative vs counterfactual assumption. |
| `3:30–4:15` | Value Chain Inbox | CEO view → `Kavya Nair` My work | Deduplicated `Rs 34.80 Cr` (not `Rs 179.72 Cr`); top customer `Kitchenworks Distributors` (`Rs 9.36 Cr`); top owner `Kavya Nair` (`98` rows) with exact stage order. |
| `4:15–5:00` | Back-Test, Data Trust & Limits | Back-Test → Data Trust Center | Honest `v2` Nov 1 (`47.6%` vs `54.0%`, `-6.4 pts`; naive `55.1%` closer on headline, worse by day/product); dynamic row-counts check (`2,196`/`2,172` vs pack `2,205`/`2,181`); honest limits (no floor-capacity model, gate-entry timing, joint multi-blocker fixes). |
