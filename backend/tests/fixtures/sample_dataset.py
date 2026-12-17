"""
Compact, invented factory dataset for CI testing when the git-ignored real `data/`
directory is absent. Covers every domain case required by the engine & audit tests:
- Approved & pending BOM lines
- Open, partially received, overdue, waiting-IQC, and unapproved (draft) POs
- Exact duplicate `po_line_id` row
- Cancelled sales order (`SO-FCANC`) still present in production plan
- Missing SO line price (`SO-FNOPRICE` omitted from `sales_order_lines.csv`)
- Weekly snapshots (`2026-10-05`, `2026-10-26`, `2026-12-07`, `2026-12-15`) with
  reserved (`so_id`) and free stock (`so_id=""`), plus pre-Oct-5 missing snapshot
- Boundary records at `>= 2026-11-01` for strict zero-leakage testing
- Zero-delivery vendor (`V-F3`) for "No history" supplier behavior
- Multi-part repeated `(so_id, fg_code, build_date)` inbox alert rows
"""

import csv
from pathlib import Path

FIXTURE_TABLES: dict[str, tuple[list[str], list[list[object]]]] = {
    "customers.csv": (
        ["customer_id", "name", "segment"],
        [
            ["CUST-F1", "Fixture Retail Co", "Retail"],
            ["CUST-F2", "Fixture Modular Ltd", "Project"],
        ],
    ),
    "vendors.csv": (
        ["vendor_id", "name", "country", "lane"],
        [
            ["V-F1", "Fixture Domestic Parts", "India", "Domestic"],
            ["V-F2", "Fixture Import Valves", "China", "Import"],
            ["V-F3", "Fixture New Vendor", "India", "Domestic"],  # 0 deliveries ("No history")
        ],
    ),
    "people.csv": (
        ["person_id", "name", "department", "role"],
        [
            ["P-F1", "Rohan Mehta", "Procurement", "Buyer"],
            ["P-F2", "Manish Gupta", "Procurement", "Purchase head"],
            ["P-F3", "Anjali Verma", "Quality", "IQC Lead"],
            ["P-F4", "Tarun Joshi", "Engineering", "NPD Head"],
        ],
    ),
    "products.csv": (
        ["product_code", "name", "type", "category", "uom"],
        [
            ["FG-OK", "Fixture Chimney 60", "FG", "Chimney", "pcs"],
            ["FG-NOPRICE", "Fixture Hob 4B", "FG", "Hob", "pcs"],
            ["FG-PEND", "Fixture Pending Model", "FG", "Chimney", "pcs"],
            ["RM-RES", "Reserved Glass Panel", "RM", "Glass", "pcs"],
            ["RM-FREE", "Shared Steel Body", "RM", "Metal", "pcs"],
            ["RM-PO", "Blower Motor", "RM", "Motor", "pcs"],
            ["RM-UNAPP", "Draft Valve Assembly", "RM", "Valve", "pcs"],
            ["RM-SHORT", "Brass Burner Set", "RM", "Burner", "pcs"],
        ],
    ),
    "bom.csv": (
        ["fg_code", "rm_code", "qty_per_fg", "bom_version", "bom_status"],
        [
            ["FG-OK", "RM-RES", 1, 1, "approved"],
            ["FG-OK", "RM-FREE", 1, 1, "approved"],
            ["FG-OK", "RM-PO", 1, 1, "approved"],
            ["FG-OK", "RM-UNAPP", 1, 1, "approved"],
            ["FG-NOPRICE", "RM-FREE", 1, 1, "approved"],
            ["FG-NOPRICE", "RM-SHORT", 1, 1, "approved"],
            ["FG-PEND", "RM-FREE", 1, 1, "pending"],
        ],
    ),
    "sales_orders.csv": (
        ["so_id", "customer_id", "created_at", "due_date", "salesperson_id", "status"],
        [
            ["SO-F1", "CUST-F1", "2026-09-20 09:00:00", "2026-12-20", "P-F1", "confirmed"],
            ["SO-F2", "CUST-F2", "2026-09-25 10:00:00", "2026-12-22", "P-F1", "confirmed"],
            ["SO-FCANC", "CUST-F1", "2026-09-26 10:00:00", "2026-12-25", "P-F1", "cancelled"],
            ["SO-FNOPRICE", "CUST-F2", "2026-09-28 11:00:00", "2026-12-26", "P-F1", "confirmed"],
        ],
    ),
    "sales_order_lines.csv": (
        ["so_line_id", "so_id", "fg_code", "qty", "unit_price"],
        [
            ["SOL-F1", "SO-F1", "FG-OK", 500, 12000],
            ["SOL-F2", "SO-F2", "FG-PEND", 150, 15000],
            ["SOL-F3", "SO-FCANC", "FG-OK", 100, 10000],
            # SO-FNOPRICE intentionally omitted -> triggers missing price ("Unknown")
        ],
    ),
    "production_plan.csv": (
        ["plan_line_id", "plan_version", "plan_status", "build_date", "so_id", "fg_code", "planned_qty"],
        [
            ["PL-OCT-1", "v1", "final", "2026-10-15", "SO-F1", "FG-OK", 100],
            ["PL-NOV-1", "v1", "final", "2026-11-10", "SO-F1", "FG-OK", 100],
            ["PL-NOV-2", "v1", "final", "2026-11-20", "SO-FNOPRICE", "FG-NOPRICE", 50],
            ["PL-DEC-1", "v1", "final", "2026-12-05", "SO-F1", "FG-OK", 60],
            ["PL-DEC-2", "v1", "final", "2026-12-18", "SO-F1", "FG-OK", 100],
            ["PL-DEC-3", "v1", "final", "2026-12-20", "SO-F2", "FG-PEND", 50],
            ["PL-DEC-4", "v1", "final", "2026-12-22", "SO-FCANC", "FG-OK", 40],
            ["PL-DEC-5", "v1", "final", "2026-12-24", "SO-FNOPRICE", "FG-NOPRICE", 50],
            ["PL-JAN-1", "v1", "draft", "2027-01-10", "SO-F1", "FG-OK", 80],
        ],
    ),
    "production_actuals.csv": (
        ["build_date", "so_id", "fg_code", "built_qty"],
        [
            ["2026-10-15", "SO-F1", "FG-OK", 90],
            ["2026-11-10", "SO-F1", "FG-OK", 80],
            # Legitimate multi-batch split on same key (30 + 25 = 55 <= 60 planned)
            ["2026-12-05", "SO-F1", "FG-OK", 30],
            ["2026-12-05", "SO-F1", "FG-OK", 25],
        ],
    ),
    "purchase_orders.csv": (
        ["po_id", "vendor_id", "buyer_id", "so_id", "created_at", "approved_at", "currency", "status"],
        [
            ["PO-FH1", "V-F1", "P-F1", "", "2026-10-01 09:00:00", "2026-10-02 10:00:00", "INR", "closed"],
            ["PO-FH2", "V-F2", "P-F1", "", "2026-10-03 09:00:00", "2026-10-04 10:00:00", "USD", "closed"],
            # Created before 2026-11-01, approved ON/AFTER 2026-11-01 (tests masking!)
            ["PO-FMASK", "V-F1", "P-F1", "", "2026-10-20 09:00:00", "2026-11-05 11:00:00", "INR", "approved"],
            # Created after 2026-11-01 (tests strict < as_of filtering!)
            ["PO-F-OPEN", "V-F2", "P-F1", "SO-F1", "2026-11-15 09:00:00", "2026-11-16 12:00:00", "CNY", "open"],
            # Unapproved / draft PO
            ["PO-F-DRAFT", "V-F1", "P-F2", "SO-F1", "2026-12-01 09:00:00", "", "INR", "draft"],
        ],
    ),
    "purchase_order_lines.csv": (
        ["po_line_id", "po_id", "rm_code", "qty", "unit_price", "promised_date", "qty_received"],
        [
            ["PO-FH1-1", "PO-FH1", "RM-FREE", 200, 500, "2026-10-10", 200],
            ["PO-FH2-1", "PO-FH2", "RM-PO", 120, 900, "2026-10-12", 120],
            ["PO-FMASK-1", "PO-FMASK", "RM-FREE", 80, 500, "2026-11-15", 80],
            # Partial receipt: 100 ordered, 30 received
            ["PO-F-OPEN-1", "PO-F-OPEN", "RM-PO", 100, 900, "2026-12-10", 30],
            # Exact duplicate PO line ID -> must be deduplicated at ingest
            ["PO-F-OPEN-1", "PO-F-OPEN", "RM-PO", 100, 900, "2026-12-10", 30],
            # Draft / unapproved PO line
            ["PO-F-DRAFT-1", "PO-F-DRAFT", "RM-UNAPP", 100, 400, "2026-12-16", 0],
        ],
    ),
    "receipts.csv": (
        ["receipt_id", "po_line_id", "gate_date", "grn_date", "qty"],
        [
            ["GRN-F1", "PO-FH1-1", "2026-10-11", "2026-10-12", 200],
            ["GRN-F2", "PO-FH2-1", "", "2026-10-18", 120],
            ["GRN-F3", "PO-FMASK-1", "2026-11-04", "2026-11-05", 80],
            # Partial receipt waiting for quality check (no QC row)
            ["GRN-F-IQC", "PO-F-OPEN-1", "2026-12-13", "2026-12-14", 30],
        ],
    ),
    "quality_checks.csv": (
        ["receipt_id", "checked_at", "qty_passed", "qty_rejected", "checked_by"],
        [
            ["GRN-F1", "2026-10-13 14:00:00", 195, 5, "P-F3"],
            ["GRN-F2", "2026-10-20 16:00:00", 118, 2, "P-F3"],
            ["GRN-F3", "2026-11-06 10:00:00", 80, 0, "P-F3"],
            # GRN-F-IQC intentionally has no QC row -> waiting for quality
        ],
    ),
    "inventory_snapshots.csv": (
        ["snapshot_date", "rm_code", "so_id", "qty_usable"],
        [
            ["2026-10-05", "RM-RES", "SO-F1", 120],
            ["2026-10-05", "RM-FREE", "", 200],
            ["2026-10-26", "RM-RES", "SO-F1", 100],
            ["2026-10-26", "RM-FREE", "", 180],
            ["2026-12-07", "RM-RES", "SO-F1", 80],
            ["2026-12-07", "RM-FREE", "", 120],
            ["2026-12-15", "RM-RES", "SO-F1", 60],
            ["2026-12-15", "RM-FREE", "", 90],
        ],
    ),
}

FIXTURE_INBOX: tuple[list[str], list[list[object]]] = (
    [
        "customer",
        "so_id",
        "so_due_date",
        "so_value",
        "fg_code",
        "fg_name",
        "build_date",
        "planned_qty",
        "value_at_risk",
        "rm_code",
        "rm_name",
        "qty_needed",
        "qty_usable",
        "stage",
        "owner",
        "days_in_stage",
        "root_cause",
        "severity",
        "vendor",
        "po_id",
    ],
    [
        [
            "Fixture Retail Co",
            "SO-F1",
            "2026-12-20",
            "6000000",
            "FG-OK",
            "Fixture Chimney 60",
            "2026-12-18",
            "100",
            "1200000",
            "RM-PO",
            "Blower Motor",
            "100",
            "0",
            "In quality check",
            "Anjali Verma",
            "1",
            "Receipt waiting for IQC clearance",
            "Critical",
            "Fixture Import Valves",
            "PO-F-OPEN",
        ],
        [
            "Fixture Retail Co",
            "SO-F1",
            "2026-12-20",
            "6000000",
            "FG-OK",
            "Fixture Chimney 60",
            "2026-12-18",
            "100",
            "1200000",
            "RM-UNAPP",
            "Draft Valve Assembly",
            "100",
            "0",
            "PO awaiting approval",
            "Manish Gupta",
            "14",
            "PO not yet approved",
            "High",
            "Fixture Domestic Parts",
            "PO-F-DRAFT",
        ],
        [
            "Fixture Modular Ltd",
            "SO-F2",
            "2026-12-22",
            "2250000",
            "FG-PEND",
            "Fixture Pending Model",
            "2026-12-20",
            "50",
            "750000",
            "RM-FREE",
            "Shared Steel Body",
            "50",
            "90",
            "BOM not approved",
            "Tarun Joshi",
            "10",
            "Pending BOM line approval",
            "High",
            "",
            "",
        ],
        [
            "Fixture Modular Ltd",
            "SO-FNOPRICE",
            "2026-12-26",
            "0",
            "FG-NOPRICE",
            "Fixture Hob 4B",
            "2026-12-24",
            "50",
            "",
            "RM-SHORT",
            "Brass Burner Set",
            "50",
            "0",
            "PO not raised",
            "Manish Gupta",
            "5",
            "No open PO covers requirement",
            "High",
            "",
            "",
        ],
    ],
)


def materialize_fixture_csvs(target_dir: Path) -> Path:
    tables_dir = target_dir / "tables"
    bonus_dir = target_dir / "bonus"
    tables_dir.mkdir(parents=True, exist_ok=True)
    bonus_dir.mkdir(parents=True, exist_ok=True)

    for fname, (headers, rows) in FIXTURE_TABLES.items():
        with open(tables_dir / fname, "w", newline="", encoding="utf-8") as fh:
            w = csv.writer(fh)
            w.writerow(headers)
            w.writerows(rows)

    inv_headers, inv_rows = FIXTURE_INBOX
    with open(bonus_dir / "value_chain_inbox.csv", "w", newline="", encoding="utf-8") as fh:
        w = csv.writer(fh)
        w.writerow(inv_headers)
        w.writerows(inv_rows)

    return target_dir
