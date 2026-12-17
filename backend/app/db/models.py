from datetime import date, datetime
from typing import Optional

from sqlalchemy import Date, DateTime, Float, ForeignKey, Index, Integer, String, Text
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column


class Base(DeclarativeBase):
    pass


class Customer(Base):
    __tablename__ = "customers"
    customer_id: Mapped[str] = mapped_column(String(32), primary_key=True)
    name: Mapped[str] = mapped_column(String(200))
    segment: Mapped[str] = mapped_column(String(100))


class Vendor(Base):
    __tablename__ = "vendors"
    vendor_id: Mapped[str] = mapped_column(String(32), primary_key=True)
    name: Mapped[str] = mapped_column(String(200))
    country: Mapped[str] = mapped_column(String(100))
    lane: Mapped[str] = mapped_column(String(32))  # Domestic / Import


class Person(Base):
    __tablename__ = "people"
    person_id: Mapped[str] = mapped_column(String(32), primary_key=True)
    name: Mapped[str] = mapped_column(String(200))
    department: Mapped[str] = mapped_column(String(100))
    role: Mapped[str] = mapped_column(String(100))


class Product(Base):
    __tablename__ = "products"
    product_code: Mapped[str] = mapped_column(String(64), primary_key=True)
    name: Mapped[str] = mapped_column(String(255))
    type: Mapped[str] = mapped_column(String(16))  # FG / RM
    category: Mapped[str] = mapped_column(String(100))
    uom: Mapped[str] = mapped_column(String(32))


class BomLine(Base):
    __tablename__ = "bom"
    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    fg_code: Mapped[str] = mapped_column(String(64), ForeignKey("products.product_code"), index=True)
    rm_code: Mapped[str] = mapped_column(String(64), ForeignKey("products.product_code"), index=True)
    qty_per_fg: Mapped[float] = mapped_column(Float)
    bom_version: Mapped[int] = mapped_column(Integer)
    bom_status: Mapped[str] = mapped_column(String(32))  # approved / pending


class SalesOrder(Base):
    __tablename__ = "sales_orders"
    so_id: Mapped[str] = mapped_column(String(32), primary_key=True)
    customer_id: Mapped[str] = mapped_column(String(32), ForeignKey("customers.customer_id"), index=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, index=True)
    due_date: Mapped[date] = mapped_column(Date, index=True)
    salesperson_id: Mapped[str] = mapped_column(String(32), ForeignKey("people.person_id"))
    status: Mapped[str] = mapped_column(String(32))  # confirmed / cancelled


class SalesOrderLine(Base):
    __tablename__ = "sales_order_lines"
    so_line_id: Mapped[str] = mapped_column(String(64), primary_key=True)
    so_id: Mapped[str] = mapped_column(String(32), ForeignKey("sales_orders.so_id"), index=True)
    fg_code: Mapped[str] = mapped_column(String(64), ForeignKey("products.product_code"), index=True)
    qty: Mapped[float] = mapped_column(Float)
    unit_price: Mapped[float] = mapped_column(Float)


class ProductionPlanLine(Base):
    __tablename__ = "production_plan"
    plan_line_id: Mapped[str] = mapped_column(String(32), primary_key=True)
    plan_version: Mapped[str] = mapped_column(String(64), index=True)
    plan_status: Mapped[str] = mapped_column(String(32))  # final / draft
    build_date: Mapped[date] = mapped_column(Date, index=True)
    so_id: Mapped[str] = mapped_column(String(32), ForeignKey("sales_orders.so_id"), index=True)
    fg_code: Mapped[str] = mapped_column(String(64), ForeignKey("products.product_code"), index=True)
    planned_qty: Mapped[float] = mapped_column(Float)

    __table_args__ = (Index("ix_plan_build_so_fg", "build_date", "so_id", "fg_code"),)


class ProductionActual(Base):
    __tablename__ = "production_actuals"
    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    build_date: Mapped[date] = mapped_column(Date, index=True)
    so_id: Mapped[str] = mapped_column(String(32), ForeignKey("sales_orders.so_id"), index=True)
    fg_code: Mapped[str] = mapped_column(String(64), ForeignKey("products.product_code"), index=True)
    built_qty: Mapped[float] = mapped_column(Float)

    __table_args__ = (Index("ix_actual_build_so_fg", "build_date", "so_id", "fg_code"),)


class PurchaseOrder(Base):
    __tablename__ = "purchase_orders"
    po_id: Mapped[str] = mapped_column(String(32), primary_key=True)
    vendor_id: Mapped[str] = mapped_column(String(32), ForeignKey("vendors.vendor_id"), index=True)
    buyer_id: Mapped[str] = mapped_column(String(32), ForeignKey("people.person_id"), index=True)
    so_id: Mapped[Optional[str]] = mapped_column(String(32), ForeignKey("sales_orders.so_id"), nullable=True, index=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, index=True)
    approved_at: Mapped[Optional[datetime]] = mapped_column(DateTime, nullable=True, index=True)
    currency: Mapped[str] = mapped_column(String(16))
    status: Mapped[str] = mapped_column(String(32))  # approved / draft


class PurchaseOrderLine(Base):
    __tablename__ = "purchase_order_lines"
    po_line_id: Mapped[str] = mapped_column(String(64), primary_key=True)
    po_id: Mapped[str] = mapped_column(String(32), ForeignKey("purchase_orders.po_id"), index=True)
    rm_code: Mapped[str] = mapped_column(String(64), ForeignKey("products.product_code"), index=True)
    qty: Mapped[float] = mapped_column(Float)
    unit_price: Mapped[float] = mapped_column(Float)  # Always INR
    promised_date: Mapped[date] = mapped_column(Date, index=True)
    qty_received: Mapped[float] = mapped_column(Float)

    __table_args__ = (Index("ix_pol_po_rm", "po_id", "rm_code"),)


class Receipt(Base):
    __tablename__ = "receipts"
    receipt_id: Mapped[str] = mapped_column(String(32), primary_key=True)
    po_line_id: Mapped[str] = mapped_column(String(64), ForeignKey("purchase_order_lines.po_line_id"), index=True)
    gate_date: Mapped[Optional[date]] = mapped_column(Date, nullable=True)
    grn_date: Mapped[date] = mapped_column(Date, index=True)
    qty: Mapped[float] = mapped_column(Float)

    __table_args__ = (Index("ix_rec_pol_grn", "po_line_id", "grn_date"),)


class QualityCheck(Base):
    __tablename__ = "quality_checks"
    receipt_id: Mapped[str] = mapped_column(String(32), ForeignKey("receipts.receipt_id"), primary_key=True)
    checked_at: Mapped[datetime] = mapped_column(DateTime, index=True)
    qty_passed: Mapped[float] = mapped_column(Float)
    qty_rejected: Mapped[float] = mapped_column(Float)
    checked_by: Mapped[str] = mapped_column(String(32), ForeignKey("people.person_id"))


class InventorySnapshot(Base):
    __tablename__ = "inventory_snapshots"
    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    snapshot_date: Mapped[date] = mapped_column(Date, index=True)
    rm_code: Mapped[str] = mapped_column(String(64), ForeignKey("products.product_code"), index=True)
    so_id: Mapped[Optional[str]] = mapped_column(String(32), ForeignKey("sales_orders.so_id"), nullable=True, index=True)
    qty_usable: Mapped[float] = mapped_column(Float)

    __table_args__ = (Index("ix_inv_snap_date_rm", "snapshot_date", "rm_code"),)


class ValueChainInboxItem(Base):
    __tablename__ = "value_chain_inbox"
    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    customer: Mapped[str] = mapped_column(String(200), index=True)
    so_id: Mapped[str] = mapped_column(String(32), index=True)
    so_due_date: Mapped[date] = mapped_column(Date)
    so_value: Mapped[float] = mapped_column(Float)
    fg_code: Mapped[str] = mapped_column(String(64), index=True)
    fg_name: Mapped[str] = mapped_column(String(255))
    build_date: Mapped[date] = mapped_column(Date, index=True)
    planned_qty: Mapped[float] = mapped_column(Float)
    value_at_risk: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    rm_code: Mapped[str] = mapped_column(String(64), index=True)
    rm_name: Mapped[str] = mapped_column(String(255))
    qty_needed: Mapped[float] = mapped_column(Float)
    qty_usable: Mapped[float] = mapped_column(Float)
    stage: Mapped[str] = mapped_column(String(64), index=True)
    owner: Mapped[str] = mapped_column(String(120), index=True)
    days_in_stage: Mapped[int] = mapped_column(Integer)
    root_cause: Mapped[str] = mapped_column(String(255))
    severity: Mapped[str] = mapped_column(String(32), index=True)
    vendor: Mapped[Optional[str]] = mapped_column(String(200), nullable=True)
    po_id: Mapped[Optional[str]] = mapped_column(String(32), nullable=True, index=True)


class DataQualityIssue(Base):
    __tablename__ = "data_quality_issues"
    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    code: Mapped[str] = mapped_column(String(64), unique=True)
    category: Mapped[str] = mapped_column(String(64))
    severity: Mapped[str] = mapped_column(String(32))  # high / medium / info
    table_name: Mapped[str] = mapped_column(String(64))
    title: Mapped[str] = mapped_column(String(255))
    affected_count: Mapped[int] = mapped_column(Integer)
    total_count: Mapped[int] = mapped_column(Integer)
    examples_json: Mapped[str] = mapped_column(Text)
    handling_policy: Mapped[str] = mapped_column(Text)
    score_impact: Mapped[str] = mapped_column(Text)
