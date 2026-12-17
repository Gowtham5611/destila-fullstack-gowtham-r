import threading
from bisect import bisect_right
from dataclasses import dataclass
from datetime import date, datetime, time

from sqlalchemy import select
from sqlalchemy.engine import Engine
from sqlalchemy.orm import Session

from app.db.models import (
    BomLine,
    Customer,
    DataQualityIssue,
    InventorySnapshot,
    Person,
    Product,
    ProductionActual,
    ProductionPlanLine,
    PurchaseOrder,
    PurchaseOrderLine,
    QualityCheck,
    Receipt,
    SalesOrder,
    SalesOrderLine,
    ValueChainInboxItem,
    Vendor,
)


@dataclass(frozen=True)
class MemCustomer:
    customer_id: str
    name: str
    segment: str


@dataclass(frozen=True)
class MemVendor:
    vendor_id: str
    name: str
    country: str
    lane: str


@dataclass(frozen=True)
class MemPerson:
    person_id: str
    name: str
    department: str
    role: str


@dataclass(frozen=True)
class MemProduct:
    product_code: str
    name: str
    type: str
    category: str
    uom: str


@dataclass(frozen=True)
class MemBomLine:
    fg_code: str
    rm_code: str
    qty_per_fg: float
    bom_version: int
    bom_status: str


@dataclass(frozen=True)
class MemSalesOrder:
    so_id: str
    customer_id: str
    created_at: datetime
    due_date: date
    salesperson_id: str
    status: str


@dataclass(frozen=True)
class MemSalesOrderLine:
    so_line_id: str
    so_id: str
    fg_code: str
    qty: float
    unit_price: float


@dataclass(frozen=True)
class MemPlanLine:
    plan_line_id: str
    plan_version: str
    plan_status: str
    build_date: date
    so_id: str
    fg_code: str
    planned_qty: float


@dataclass(frozen=True)
class MemActual:
    build_date: date
    so_id: str
    fg_code: str
    built_qty: float


@dataclass(frozen=True)
class MemPO:
    po_id: str
    vendor_id: str
    buyer_id: str
    so_id: str | None
    created_at: datetime
    approved_at: datetime | None
    currency: str
    status: str


@dataclass(frozen=True)
class MemPOLine:
    po_line_id: str
    po_id: str
    rm_code: str
    qty: float
    unit_price: float
    promised_date: date
    qty_received: float


@dataclass(frozen=True)
class MemReceipt:
    receipt_id: str
    po_line_id: str
    gate_date: date | None
    grn_date: date
    qty: float


@dataclass(frozen=True)
class MemQC:
    receipt_id: str
    checked_at: datetime
    qty_passed: float
    qty_rejected: float
    checked_by: str


@dataclass(frozen=True)
class MemInvSnapshot:
    snapshot_date: date
    rm_code: str
    so_id: str | None
    qty_usable: float


class ImmutableMemoryStore:
    """Thread-safe immutable snapshot of all factory tables loaded once from DB at startup."""

    def __init__(self, db: Session):
        self.customers = {
            c.customer_id: MemCustomer(c.customer_id, c.name, c.segment)
            for c in db.scalars(select(Customer)).all()
        }
        self.vendors = {
            v.vendor_id: MemVendor(v.vendor_id, v.name, v.country, v.lane)
            for v in db.scalars(select(Vendor)).all()
        }
        self.people = {
            p.person_id: MemPerson(p.person_id, p.name, p.department, p.role)
            for p in db.scalars(select(Person)).all()
        }
        self.products = {
            p.product_code: MemProduct(p.product_code, p.name, p.type, p.category, p.uom)
            for p in db.scalars(select(Product)).all()
        }
        self.bom_lines = tuple(
            MemBomLine(b.fg_code, b.rm_code, b.qty_per_fg, b.bom_version, b.bom_status)
            for b in db.scalars(select(BomLine)).all()
        )
        self.sales_orders = tuple(
            MemSalesOrder(s.so_id, s.customer_id, s.created_at, s.due_date, s.salesperson_id, s.status)
            for s in db.scalars(select(SalesOrder)).all()
        )
        self.sales_order_lines = tuple(
            MemSalesOrderLine(l.so_line_id, l.so_id, l.fg_code, l.qty, l.unit_price)
            for l in db.scalars(select(SalesOrderLine)).all()
        )
        self.all_plan_lines = tuple(
            MemPlanLine(p.plan_line_id, p.plan_version, p.plan_status, p.build_date, p.so_id, p.fg_code, p.planned_qty)
            for p in db.scalars(
                select(ProductionPlanLine).order_by(ProductionPlanLine.build_date, ProductionPlanLine.plan_line_id)
            ).all()
        )
        self.plan_by_month: dict[str, tuple[MemPlanLine, ...]] = {}
        tmp_m: dict[str, list[MemPlanLine]] = {}
        for pl in self.all_plan_lines:
            tmp_m.setdefault(pl.build_date.strftime("%Y-%m"), []).append(pl)
        for m, lst in tmp_m.items():
            self.plan_by_month[m] = tuple(lst)
        self.available_months = sorted(self.plan_by_month.keys())

        self.actuals = tuple(
            MemActual(a.build_date, a.so_id, a.fg_code, a.built_qty)
            for a in db.scalars(select(ProductionActual).order_by(ProductionActual.build_date, ProductionActual.id)).all()
        )
        self.purchase_orders = tuple(
            MemPO(p.po_id, p.vendor_id, p.buyer_id, p.so_id, p.created_at, p.approved_at, p.currency, p.status)
            for p in db.scalars(select(PurchaseOrder)).all()
        )
        self.purchase_order_lines = tuple(
            MemPOLine(pl.po_line_id, pl.po_id, pl.rm_code, pl.qty, pl.unit_price, pl.promised_date, pl.qty_received)
            for pl in db.scalars(select(PurchaseOrderLine)).all()
        )
        self.receipts = tuple(
            MemReceipt(r.receipt_id, r.po_line_id, r.gate_date, r.grn_date, r.qty)
            for r in db.scalars(select(Receipt)).all()
        )
        self.quality_checks = tuple(
            MemQC(q.receipt_id, q.checked_at, q.qty_passed, q.qty_rejected, q.checked_by)
            for q in db.scalars(select(QualityCheck)).all()
        )
        self.inv_by_date: dict[date, tuple[MemInvSnapshot, ...]] = {}
        tmp_inv: dict[date, list[MemInvSnapshot]] = {}
        for i in db.scalars(select(InventorySnapshot)).all():
            tmp_inv.setdefault(i.snapshot_date, []).append(
                MemInvSnapshot(i.snapshot_date, i.rm_code, i.so_id, i.qty_usable)
            )
        for d, inv_lst in tmp_inv.items():
            self.inv_by_date[d] = tuple(inv_lst)
        self.sorted_snapshot_dates = sorted(self.inv_by_date.keys())

        self.inbox_items = tuple(db.scalars(select(ValueChainInboxItem)).all())
        self.data_quality_issues = tuple(db.scalars(select(DataQualityIssue)).all())
        bind_obj = db.get_bind()
        if isinstance(bind_obj, Engine):
            self.db_url = str(bind_obj.url)
        elif bind_obj is not None:
            self.db_url = str(bind_obj.engine.url)
        else:
            self.db_url = ""

    def latest_snapshot_date(self, as_of: date) -> date | None:
        idx = bisect_right(self.sorted_snapshot_dates, as_of) - 1
        return self.sorted_snapshot_dates[idx] if idx >= 0 else None

    def slice_as_of(self, as_of: date, month: str):
        """Return strictly as_of-scoped collections matching SQL repository semantics."""
        cutoff_dt = datetime.combine(as_of, time.min)
        so_map = {s.so_id: s for s in self.sales_orders if s.created_at < cutoff_dt}
        sol_map = {(l.so_id, l.fg_code): l for l in self.sales_order_lines if l.so_id in so_map}
        plan_lines = list(self.plan_by_month.get(month, ()))
        actuals = [a for a in self.actuals if a.build_date < as_of]

        po_map: dict[str, MemPO] = {}
        for po in self.purchase_orders:
            if po.created_at < cutoff_dt:
                approved_before = po.approved_at is not None and po.approved_at < cutoff_dt
                po_map[po.po_id] = MemPO(
                    po_id=po.po_id,
                    vendor_id=po.vendor_id,
                    buyer_id=po.buyer_id,
                    so_id=po.so_id,
                    created_at=po.created_at,
                    approved_at=po.approved_at if approved_before else None,
                    currency=po.currency,
                    status="approved" if approved_before else "draft",
                )

        pol_list = [pl for pl in self.purchase_order_lines if pl.po_id in po_map]
        pol_ids = {pl.po_line_id for pl in pol_list}

        receipts: list[MemReceipt] = []
        rec_ids: set[str] = set()
        for r in self.receipts:
            if r.po_line_id in pol_ids and r.grn_date < as_of:
                gate = r.gate_date if (r.gate_date is not None and r.gate_date < as_of) else None
                receipts.append(MemReceipt(r.receipt_id, r.po_line_id, gate, r.grn_date, r.qty))
                rec_ids.add(r.receipt_id)

        qc_map = {
            q.receipt_id: q
            for q in self.quality_checks
            if q.receipt_id in rec_ids and q.checked_at < cutoff_dt
        }

        snap_d = self.latest_snapshot_date(as_of)
        inv_rows = list(self.inv_by_date[snap_d]) if snap_d is not None else []
        return (
            snap_d,
            so_map,
            sol_map,
            plan_lines,
            actuals,
            po_map,
            pol_list,
            receipts,
            qc_map,
            inv_rows,
        )


_STORE_LOCK = threading.Lock()
_STORES: dict[str, ImmutableMemoryStore] = {}


def get_memory_store(db: Session) -> ImmutableMemoryStore | None:
    """Return cached ImmutableMemoryStore for persistent DB URLs; skip for ephemeral :memory: tests."""
    bind = db.get_bind()
    if isinstance(bind, Engine):
        url_str = str(bind.url)
    elif bind is not None:
        url_str = str(bind.engine.url)
    else:
        url_str = ""
    if not url_str or ":memory:" in url_str:
        return None
    with _STORE_LOCK:
        store = _STORES.get(url_str)
        if store is None:
            store = ImmutableMemoryStore(db)
            _STORES[url_str] = store
        return store


def invalidate_memory_store(url_str: str | None = None) -> None:
    with _STORE_LOCK:
        if url_str:
            _STORES.pop(url_str, None)
        else:
            _STORES.clear()
