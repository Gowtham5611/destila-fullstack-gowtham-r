from dataclasses import dataclass
from datetime import date, datetime, time
from typing import Optional

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.repositories.memory_store import get_memory_store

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
class SnapshotBundle:
    as_of: date
    snapshot_date: Optional[date]
    has_snapshot: bool
    customers: dict[str, Customer]
    vendors: dict[str, Vendor]
    people: dict[str, Person]
    products: dict[str, Product]
    bom_lines: list[BomLine]
    sales_orders: dict[str, SalesOrder]
    sales_order_lines: dict[tuple[str, str], SalesOrderLine]
    all_plan_lines: list[ProductionPlanLine]
    plan_lines: list[ProductionPlanLine]
    actuals: list[ProductionActual]
    purchase_orders: dict[str, PurchaseOrder]
    purchase_order_lines: list[PurchaseOrderLine]
    receipts: list[Receipt]
    quality_checks: dict[str, QualityCheck]
    inventory_rows: list[InventorySnapshot]
    data_quality_issues: list[DataQualityIssue]


class AsOfRepository:
    """Strict as_of-scoped repository enforcing zero future leakage at the SQL layer."""

    def __init__(self, db: Session, use_memory_store: bool = True):
        self.db = db
        self.use_memory_store = use_memory_store

    def get_snapshot_bundle(self, as_of: date, month: str) -> SnapshotBundle:
        store = get_memory_store(self.db) if self.use_memory_store else None
        if store is not None:
            (
                latest_snap_date,
                sales_orders,
                sales_order_lines,
                plan_lines,
                actuals,
                purchase_orders,
                purchase_order_lines,
                receipts,
                quality_checks,
                inventory_rows,
            ) = store.slice_as_of(as_of, month)
            return SnapshotBundle(
                as_of=as_of,
                snapshot_date=latest_snap_date,
                has_snapshot=latest_snap_date is not None,
                customers=store.customers,  # type: ignore[arg-type]
                vendors=store.vendors,  # type: ignore[arg-type]
                people=store.people,  # type: ignore[arg-type]
                products=store.products,  # type: ignore[arg-type]
                bom_lines=list(store.bom_lines),  # type: ignore[arg-type]
                sales_orders=sales_orders,  # type: ignore[arg-type]
                sales_order_lines=sales_order_lines,  # type: ignore[arg-type]
                all_plan_lines=list(store.all_plan_lines),  # type: ignore[arg-type]
                plan_lines=plan_lines,  # type: ignore[arg-type]
                actuals=actuals,  # type: ignore[arg-type]
                purchase_orders=purchase_orders,  # type: ignore[arg-type]
                purchase_order_lines=purchase_order_lines,  # type: ignore[arg-type]
                receipts=receipts,  # type: ignore[arg-type]
                quality_checks=quality_checks,  # type: ignore[arg-type]
                inventory_rows=inventory_rows,  # type: ignore[arg-type]
                data_quality_issues=list(store.data_quality_issues),
            )

        cutoff_dt = datetime.combine(as_of, time.min)  # YYYY-MM-DD 00:00:00

        customers = {c.customer_id: c for c in self.db.scalars(select(Customer)).all()}
        vendors = {v.vendor_id: v for v in self.db.scalars(select(Vendor)).all()}
        people = {p.person_id: p for p in self.db.scalars(select(Person)).all()}
        products = {p.product_code: p for p in self.db.scalars(select(Product)).all()}
        bom_lines = list(self.db.scalars(select(BomLine)).all())

        # Sales orders strictly before as_of (created_at < cutoff_dt)
        so_rows = self.db.scalars(
            select(SalesOrder).where(SalesOrder.created_at < cutoff_dt)
        ).all()
        sales_orders = {s.so_id: s for s in so_rows}
        sol_rows = self.db.scalars(
            select(SalesOrderLine).where(SalesOrderLine.so_id.in_(list(sales_orders.keys())))
        ).all() if sales_orders else []
        sales_order_lines = {(l.so_id, l.fg_code): l for l in sol_rows}

        # Production plan (we load all plan lines for integrity checks and target month lines)
        all_plan_lines = list(
            self.db.scalars(
                select(ProductionPlanLine).order_by(
                    ProductionPlanLine.build_date, ProductionPlanLine.plan_line_id
                )
            ).all()
        )
        month_prefix = f"{month}-"
        plan_lines = [
            p for p in all_plan_lines if p.build_date.isoformat().startswith(month_prefix)
        ]

        # Production actuals strictly before as_of (build_date < as_of)
        actuals = list(
            self.db.scalars(
                select(ProductionActual)
                .where(ProductionActual.build_date < as_of)
                .order_by(ProductionActual.build_date, ProductionActual.id)
            ).all()
        )

        # Purchase orders created strictly before as_of; mask approvals dated >= as_of
        raw_pos = self.db.scalars(
            select(PurchaseOrder).where(PurchaseOrder.created_at < cutoff_dt)
        ).all()
        purchase_orders: dict[str, PurchaseOrder] = {}
        for po in raw_pos:
            approved_before = po.approved_at is not None and po.approved_at < cutoff_dt
            purchase_orders[po.po_id] = PurchaseOrder(
                po_id=po.po_id,
                vendor_id=po.vendor_id,
                buyer_id=po.buyer_id,
                so_id=po.so_id,
                created_at=po.created_at,
                approved_at=po.approved_at if approved_before else None,
                currency=po.currency,
                status="approved" if approved_before else "draft",
            )

        po_ids = list(purchase_orders.keys())
        purchase_order_lines = (
            list(
                self.db.scalars(
                    select(PurchaseOrderLine).where(PurchaseOrderLine.po_id.in_(po_ids))
                ).all()
            )
            if po_ids
            else []
        )
        pol_ids = [pl.po_line_id for pl in purchase_order_lines]

        # Receipts strictly before as_of (grn_date < as_of)
        raw_receipts = (
            self.db.scalars(
                select(Receipt)
                .where(Receipt.po_line_id.in_(pol_ids), Receipt.grn_date < as_of)
            ).all()
            if pol_ids
            else []
        )
        receipts: list[Receipt] = []
        for r in raw_receipts:
            gate = r.gate_date if (r.gate_date is not None and r.gate_date < as_of) else None
            receipts.append(
                Receipt(
                    receipt_id=r.receipt_id,
                    po_line_id=r.po_line_id,
                    gate_date=gate,
                    grn_date=r.grn_date,
                    qty=r.qty,
                )
            )
        rec_ids = [r.receipt_id for r in receipts]

        # Quality checks strictly before as_of (checked_at < cutoff_dt)
        qc_rows = (
            self.db.scalars(
                select(QualityCheck).where(
                    QualityCheck.receipt_id.in_(rec_ids),
                    QualityCheck.checked_at < cutoff_dt,
                )
            ).all()
            if rec_ids
            else []
        )
        quality_checks = {q.receipt_id: q for q in qc_rows}

        # Latest inventory snapshot <= as_of
        latest_snap_date = self.db.scalar(
            select(func.max(InventorySnapshot.snapshot_date)).where(
                InventorySnapshot.snapshot_date <= as_of
            )
        )
        inventory_rows = (
            list(
                self.db.scalars(
                    select(InventorySnapshot).where(
                        InventorySnapshot.snapshot_date == latest_snap_date
                    )
                ).all()
            )
            if latest_snap_date is not None
            else []
        )

        data_quality_issues = list(self.db.scalars(select(DataQualityIssue)).all())

        return SnapshotBundle(
            as_of=as_of,
            snapshot_date=latest_snap_date,
            has_snapshot=latest_snap_date is not None,
            customers=customers,
            vendors=vendors,
            people=people,
            products=products,
            bom_lines=bom_lines,
            sales_orders=sales_orders,
            sales_order_lines=sales_order_lines,
            all_plan_lines=all_plan_lines,
            plan_lines=plan_lines,
            actuals=actuals,
            purchase_orders=purchase_orders,
            purchase_order_lines=purchase_order_lines,
            receipts=receipts,
            quality_checks=quality_checks,
            inventory_rows=inventory_rows,
            data_quality_issues=data_quality_issues,
        )

    def get_inbox_items(self) -> list[ValueChainInboxItem]:
        store = get_memory_store(self.db) if self.use_memory_store else None
        if store is not None:
            return list(store.inbox_items)
        return list(self.db.scalars(select(ValueChainInboxItem)).all())

    def get_available_months(self) -> list[str]:
        store = get_memory_store(self.db) if self.use_memory_store else None
        if store is not None:
            return list(store.available_months)
        rows = self.db.scalars(select(ProductionPlanLine.build_date)).all()
        return sorted({d.strftime("%Y-%m") for d in rows})

    def get_all_actuals(self) -> list[ProductionActual]:
        store = get_memory_store(self.db) if self.use_memory_store else None
        if store is not None:
            return list(store.actuals)  # type: ignore[return-value]
        return list(self.db.scalars(select(ProductionActual)).all())

    def get_data_quality_issues(self) -> list[DataQualityIssue]:
        store = get_memory_store(self.db) if self.use_memory_store else None
        if store is not None:
            return list(store.data_quality_issues)
        return list(self.db.scalars(select(DataQualityIssue).order_by(DataQualityIssue.id)).all())
