from datetime import date, datetime
from typing import Any, Optional

from pydantic import BaseModel, Field


class ReadinessMetrics(BaseModel):
    planned_units: float
    can_build_today_units: Optional[float]  # None when inventory snapshot is Unknown
    expected_units: float
    low_units: float
    high_units: float
    can_build_today_pct: Optional[float]
    expected_pct: float
    low_pct: float
    high_pct: float
    planned_value_inr: Optional[float]
    value_at_risk_inr: Optional[float]
    unknown_price_units: float
    has_unknown_price: bool


class PlanIntegritySummary(BaseModel):
    reported_score_pct: float
    honest_score_pct: float
    reported_planned_units: float
    deferred_out_units: float
    deferred_out_lines: int
    carried_over_units: float
    carried_over_lines: int
    cancelled_so_units: float
    cancelled_so_lines: int
    active_so_score_pct: float
    carryover_catchup_built_units: float
    explanation: str


class DataConfidenceBadge(BaseModel):
    level: str  # High / Medium / Low
    score_pct: float
    snapshot_date: Optional[date]
    has_snapshot: bool
    unknown_price_lines: int
    pending_bom_lines: int
    waiting_iqc_receipts: int
    unapproved_open_pos: int
    summary: str


class ChaseActionOut(BaseModel):
    action_id: str
    rank: int
    action_type: str  # Approve BOM / Approve PO / Clear IQC / Chase Vendor / Raise PO
    title: str
    target_key: str
    rm_code: Optional[str] = None
    rm_name: Optional[str] = None
    po_id: Optional[str] = None
    vendor_id: Optional[str] = None
    vendor_name: Optional[str] = None
    owner: str
    owner_role: str
    days_stuck: int
    earliest_build_date: date
    affected_orders_count: int
    affected_orders: list[str]
    units_unlocked: float
    readiness_points_unlocked: float
    value_unlocked_inr: Optional[float]
    urgency_weight: float
    recoverability: float
    rank_score: float
    confidence: str
    why_ranked: str


class PartStatusOut(BaseModel):
    rm_code: str
    rm_name: str
    uom: str
    qty_per_fg: float
    required_qty: float
    reserved_stock_used: Optional[float]
    free_stock_used: Optional[float]
    usable_now: Optional[float]
    in_iqc_qty: float
    incoming_expected: float
    shortfall_after_po: float
    bom_status: str
    stage: str
    owner: str
    limiting_factor: bool
    po_links: list[dict[str, Any]]
    reason: str


class PlanLineOut(BaseModel):
    plan_line_id: str
    build_date: date
    so_id: str
    customer_name: str
    fg_code: str
    fg_name: str
    is_past: bool
    planned_qty: float
    actual_built_qty: Optional[float]
    can_build_today_units: Optional[float]
    expected_units: float
    low_units: float
    high_units: float
    order_value_inr: Optional[float]
    value_at_risk_inr: Optional[float]
    so_status: str
    primary_blocker: str
    why_sentence: str
    parts: list[PartStatusOut] = []


class DaySummaryOut(BaseModel):
    build_date: date
    is_past: bool
    metrics: ReadinessMetrics
    line_count: int
    primary_blocker: str
    why_sentence: str


class OrderSummaryOut(BaseModel):
    so_id: str
    customer_id: str
    customer_name: str
    customer_segment: str
    due_date: date
    so_status: str
    metrics: ReadinessMetrics
    line_count: int
    products: list[str]
    primary_blocker: str
    why_sentence: str


class ProductSummaryOut(BaseModel):
    fg_code: str
    fg_name: str
    category: str
    bom_approved: bool
    metrics: ReadinessMetrics
    line_count: int
    orders: list[str]
    primary_blocker: str
    why_sentence: str


class DashboardResponse(BaseModel):
    as_of: date
    month: str
    available_months: list[str]
    headline_sentence: str
    past_built_against_plan: float
    past_planned_units: float
    carryover_catchup_built: float
    future_planned_units: float
    future_expected_units: float
    metrics: ReadinessMetrics
    plan_integrity: PlanIntegritySummary
    confidence: DataConfidenceBadge
    days: list[DaySummaryOut]
    orders: list[OrderSummaryOut]
    products: list[ProductSummaryOut]
    top_actions: list[ChaseActionOut]


class SimulateRequest(BaseModel):
    as_of: date
    month: str
    approve_bom_fgs: list[str] = Field(default_factory=list)
    approve_po_ids: list[str] = Field(default_factory=list)
    clear_iqc_po_ids: list[str] = Field(default_factory=list)
    expedite_po_ids: list[str] = Field(default_factory=list)
    po_date_shifts: dict[str, int] = Field(default_factory=dict)
    mark_po_arrived: list[str] = Field(default_factory=list)
    reject_po_qty: dict[str, float] = Field(default_factory=dict)
    vendor_reliability_mult: dict[str, float] = Field(default_factory=dict)
    add_free_stock: dict[str, float] = Field(default_factory=dict)


class SimulateResponse(BaseModel):
    as_of: date
    month: str
    baseline: ReadinessMetrics
    simulated: ReadinessMetrics
    delta_units: float
    delta_pct_points: float
    delta_value_at_risk_inr: Optional[float]
    baseline_actions: list[ChaseActionOut]
    simulated_actions: list[ChaseActionOut]
    resolved_action_ids: list[str]
