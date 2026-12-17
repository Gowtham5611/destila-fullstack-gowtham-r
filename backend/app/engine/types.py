from dataclasses import dataclass, field
from datetime import date, datetime
from typing import Optional

from app.repositories.as_of_repo import SnapshotBundle


@dataclass(frozen=True)
class ScoreParameters:
    k_shrink: float = 10.0
    alpha_iqc_prior: float = 500.0
    min_tail_samples: int = 5
    stale_hazard_per_day: float = 0.08
    stale_overdue_decay: float = 0.035
    unapproved_approval_lag_days: int = 2
    unapproved_conversion: float = 0.45
    partly_received_boost: float = 1.10
    default_iqc_lag_days: int = 2
    mc_runs: int = 500
    mc_seed: int = 42
    prob_calibration_gamma: float = 1.0  # >1 conservative, <1 optimistic


@dataclass(frozen=True)
class VendorInfo:
    vendor_id: str
    name: str
    country: str
    lane: str


@dataclass(frozen=True)
class BomItem:
    fg_code: str
    rm_code: str
    qty_per_fg: float
    bom_status: str


@dataclass(frozen=True)
class PlanItem:
    plan_line_id: str
    plan_version: str
    plan_status: str
    build_date: date
    so_id: str
    fg_code: str
    planned_qty: float


@dataclass(frozen=True)
class ActualItem:
    build_date: date
    so_id: str
    fg_code: str
    built_qty: float


@dataclass(frozen=True)
class PoInfo:
    po_id: str
    vendor_id: str
    buyer_id: str
    so_id: Optional[str]
    created_at: datetime
    approved_at: Optional[datetime]
    currency: str
    status: str


@dataclass(frozen=True)
class PoLineInfo:
    po_line_id: str
    po_id: str
    rm_code: str
    qty: float
    unit_price: float
    promised_date: date


@dataclass(frozen=True)
class ReceiptInfo:
    receipt_id: str
    po_line_id: str
    gate_date: Optional[date]
    grn_date: date
    qty: float


@dataclass(frozen=True)
class QcInfo:
    receipt_id: str
    checked_at: datetime
    qty_passed: float
    qty_rejected: float


@dataclass(frozen=True)
class EngineData:
    as_of: date
    month: str
    snapshot_date: Optional[date]
    has_snapshot: bool
    customers: dict[str, tuple[str, str]]  # id -> (name, segment)
    vendors: dict[str, VendorInfo]
    people: dict[str, tuple[str, str, str]]  # id -> (name, dept, role)
    products: dict[str, tuple[str, str, str, str]]  # code -> (name, type, category, uom)
    bom_by_fg: dict[str, list[BomItem]]
    sales_orders: dict[str, tuple[str, date, str]]  # so_id -> (customer_id, due_date, status)
    so_line_prices: dict[tuple[str, str], float]  # (so_id, fg_code) -> unit_price
    all_plan_lines: list[PlanItem]
    plan_lines: list[PlanItem]
    actuals: list[ActualItem]
    purchase_orders: dict[str, PoInfo]
    purchase_order_lines: list[PoLineInfo]
    receipts: list[ReceiptInfo]
    quality_checks: dict[str, QcInfo]
    reserved_stock: dict[tuple[str, str], float]  # (rm_code, so_id) -> qty
    free_stock: dict[str, float]  # rm_code -> qty


@dataclass
class SimulationOverrides:
    """What-if or counterfactual modifications to apply in-memory without touching DB."""
    approve_bom_fgs: set[str] = field(default_factory=set)
    approve_po_ids: set[str] = field(default_factory=set)
    clear_iqc_po_ids: set[str] = field(default_factory=set)
    expedite_po_ids: set[str] = field(default_factory=set)  # force timely arrival
    raise_po_keys: set[tuple[str, str]] = field(default_factory=set)  # (rm_code, so_id)
    po_date_shifts: dict[str, int] = field(default_factory=dict)  # po_id -> delta days on promised_date
    mark_po_arrived: set[str] = field(default_factory=set)  # po_id arrived & passed today
    reject_po_qty: dict[str, float] = field(default_factory=dict)  # po_id -> extra rejected units
    vendor_reliability_mult: dict[str, float] = field(default_factory=dict)  # vendor_id -> prob multiplier
    add_free_stock: dict[str, float] = field(default_factory=dict)  # rm_code -> extra free units


def bundle_to_engine_data(bundle: SnapshotBundle, month: str) -> EngineData:
    bom_by_fg: dict[str, list[BomItem]] = {}
    for b in bundle.bom_lines:
        bom_by_fg.setdefault(b.fg_code, []).append(
            BomItem(fg_code=b.fg_code, rm_code=b.rm_code, qty_per_fg=b.qty_per_fg, bom_status=b.bom_status)
        )

    reserved_stock: dict[tuple[str, str], float] = {}
    free_stock: dict[str, float] = {}
    for inv in bundle.inventory_rows:
        if inv.so_id:
            key = (inv.rm_code, inv.so_id)
            reserved_stock[key] = reserved_stock.get(key, 0.0) + inv.qty_usable
        else:
            free_stock[inv.rm_code] = free_stock.get(inv.rm_code, 0.0) + inv.qty_usable

    return EngineData(
        as_of=bundle.as_of,
        month=month,
        snapshot_date=bundle.snapshot_date,
        has_snapshot=bundle.has_snapshot,
        customers={k: (v.name, v.segment) for k, v in bundle.customers.items()},
        vendors={
            k: VendorInfo(vendor_id=v.vendor_id, name=v.name, country=v.country, lane=v.lane)
            for k, v in bundle.vendors.items()
        },
        people={k: (v.name, v.department, v.role) for k, v in bundle.people.items()},
        products={k: (v.name, v.type, v.category, v.uom) for k, v in bundle.products.items()},
        bom_by_fg=bom_by_fg,
        sales_orders={
            k: (v.customer_id, v.due_date, v.status) for k, v in bundle.sales_orders.items()
        },
        so_line_prices={k: v.unit_price for k, v in bundle.sales_order_lines.items()},
        all_plan_lines=[
            PlanItem(
                plan_line_id=p.plan_line_id,
                plan_version=p.plan_version,
                plan_status=p.plan_status,
                build_date=p.build_date,
                so_id=p.so_id,
                fg_code=p.fg_code,
                planned_qty=p.planned_qty,
            )
            for p in bundle.all_plan_lines
        ],
        plan_lines=[
            PlanItem(
                plan_line_id=p.plan_line_id,
                plan_version=p.plan_version,
                plan_status=p.plan_status,
                build_date=p.build_date,
                so_id=p.so_id,
                fg_code=p.fg_code,
                planned_qty=p.planned_qty,
            )
            for p in bundle.plan_lines
        ],
        actuals=[
            ActualItem(
                build_date=a.build_date,
                so_id=a.so_id,
                fg_code=a.fg_code,
                built_qty=a.built_qty,
            )
            for a in bundle.actuals
        ],
        purchase_orders={
            k: PoInfo(
                po_id=v.po_id,
                vendor_id=v.vendor_id,
                buyer_id=v.buyer_id,
                so_id=v.so_id,
                created_at=v.created_at,
                approved_at=v.approved_at,
                currency=v.currency,
                status=v.status,
            )
            for k, v in bundle.purchase_orders.items()
        },
        purchase_order_lines=[
            PoLineInfo(
                po_line_id=pl.po_line_id,
                po_id=pl.po_id,
                rm_code=pl.rm_code,
                qty=pl.qty,
                unit_price=pl.unit_price,
                promised_date=pl.promised_date,
            )
            for pl in bundle.purchase_order_lines
        ],
        receipts=[
            ReceiptInfo(
                receipt_id=r.receipt_id,
                po_line_id=r.po_line_id,
                gate_date=r.gate_date,
                grn_date=r.grn_date,
                qty=r.qty,
            )
            for r in bundle.receipts
        ],
        quality_checks={
            k: QcInfo(
                receipt_id=v.receipt_id,
                checked_at=v.checked_at,
                qty_passed=v.qty_passed,
                qty_rejected=v.qty_rejected,
            )
            for k, v in bundle.quality_checks.items()
        },
        reserved_stock=reserved_stock,
        free_stock=free_stock,
    )
