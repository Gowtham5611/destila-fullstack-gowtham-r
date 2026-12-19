export interface ReadinessMetrics {
  planned_units: number;
  can_build_today_units: number | null;
  expected_units: number;
  low_units: number;
  high_units: number;
  can_build_today_pct: number | null;
  expected_pct: number;
  low_pct: number;
  high_pct: number;
  planned_value_inr: number | null;
  value_at_risk_inr: number | null;
  unknown_price_units: number;
  has_unknown_price: boolean;
}

export interface DeferredLine {
  plan_line_id: string;
  so_id: string;
  customer_name: string;
  fg_code: string;
  original_due_date: string;
  moved_to_date: string;
  planned_qty: number;
  value_inr: number | null;
  has_unknown_price: boolean;
}

export interface PlanIntegritySummary {
  reported_score_pct: number;
  honest_score_pct: number;
  reported_planned_units: number;
  deferred_out_units: number;
  deferred_out_lines: number;
  carried_over_units: number;
  carried_over_lines: number;
  cancelled_so_units: number;
  cancelled_so_lines: number;
  active_so_score_pct: number;
  carryover_catchup_built_units: number;
  explanation: string;
  deferred_out_detail?: DeferredLine[];
}

export interface DataConfidenceBadge {
  level: string;
  score_pct: number;
  snapshot_date: string | null;
  has_snapshot: boolean;
  unknown_price_lines: number;
  pending_bom_lines: number;
  waiting_iqc_receipts: number;
  unapproved_open_pos: number;
  summary: string;
}

export interface ChaseAction {
  action_id: string;
  rank: number;
  action_type: string;
  title: string;
  target_key: string;
  rm_code: string | null;
  rm_name: string | null;
  po_id: string | null;
  vendor_id: string | null;
  vendor_name: string | null;
  owner: string;
  owner_role: string;
  days_stuck: number;
  earliest_build_date: string;
  affected_orders_count: number;
  affected_orders: string[];
  units_unlocked: number;
  readiness_points_unlocked: number;
  value_unlocked_inr: number | null;
  urgency_weight: number;
  recoverability: number;
  rank_score: number;
  confidence: string;
  why_ranked: string;
  po_qty?: number | null;
  promised_date?: string | null;
  days_past_promise?: number | null;
  call_message?: string;
}

export interface DaySummary {
  build_date: string;
  is_past: boolean;
  metrics: ReadinessMetrics;
  line_count: number;
  primary_blocker: string;
  why_sentence: string;
  safe_to_promise_date?: string | null;
  safe_to_promise_note?: string;
}

export interface OrderSummary {
  so_id: string;
  customer_id: string;
  customer_name: string;
  customer_segment: string;
  due_date: string;
  so_status: string;
  metrics: ReadinessMetrics;
  line_count: number;
  products: string[];
  primary_blocker: string;
  why_sentence: string;
  safe_to_promise_date?: string | null;
  safe_to_promise_note?: string;
}

export interface ProductSummary {
  fg_code: string;
  fg_name: string;
  category: string;
  bom_approved: boolean;
  metrics: ReadinessMetrics;
  line_count: number;
  orders: string[];
  primary_blocker: string;
  why_sentence: string;
  safe_to_promise_date?: string | null;
  safe_to_promise_note?: string;
}

export interface DashboardResponse {
  as_of: string;
  month: string;
  available_months: string[];
  headline_sentence: string;
  past_built_against_plan: number;
  past_planned_units: number;
  carryover_catchup_built: number;
  future_planned_units: number;
  future_expected_units: number;
  metrics: ReadinessMetrics;
  plan_integrity: PlanIntegritySummary;
  confidence: DataConfidenceBadge;
  days: DaySummary[];
  orders: OrderSummary[];
  products: ProductSummary[];
  top_actions: ChaseAction[];
}

export interface PartStatus {
  rm_code: string;
  rm_name: string;
  uom: string;
  qty_per_fg: number;
  required_qty: number;
  reserved_stock_used: number | null;
  free_stock_used: number | null;
  usable_now: number | null;
  in_iqc_qty: number;
  incoming_expected: number;
  shortfall_after_po: number;
  bom_status: string;
  stage: string;
  owner: string;
  limiting_factor: boolean;
  po_links: Array<{
    po_id: string;
    po_line_id: string;
    vendor_id: string;
    vendor_name: string;
    buyer: string;
    promised_date: string;
    is_approved: boolean;
    allocated_iqc: number;
    allocated_unreceived: number;
    expected_usable: number;
    currency: string;
  }>;
  reason: string;
}

export interface PlanLineDetail {
  plan_line_id: string;
  build_date: string;
  so_id: string;
  customer_name: string;
  fg_code: string;
  fg_name: string;
  is_past: boolean;
  planned_qty: number;
  actual_built_qty: number | null;
  can_build_today_units: number | null;
  expected_units: number;
  low_units: number;
  high_units: number;
  order_value_inr: number | null;
  value_at_risk_inr: number | null;
  so_status: string;
  primary_blocker: string;
  why_sentence: string;
  parts: PartStatus[];
}

export interface InboxItem {
  id: number;
  customer: string;
  so_id: string;
  so_due_date: string;
  so_value: number;
  fg_code: string;
  fg_name: string;
  build_date: string;
  planned_qty: number;
  value_at_risk: number | null;
  rm_code: string;
  rm_name: string;
  qty_needed: number;
  qty_usable: number;
  stage: string;
  owner: string;
  days_in_stage: number;
  root_cause: string;
  severity: "Critical" | "Warning" | "Watch";
  vendor: string | null;
  po_id: string | null;
  recommended_action: string;
}

export interface InboxResponse {
  as_of: string;
  total_unfiltered: number;
  total_filtered: number;
  facets: {
    stages: string[];
    owners: string[];
    severities: string[];
    customers: string[];
    vendors: string[];
  };
  counts_by_stage: Record<string, number>;
  counts_by_owner: Record<string, number>;
  counts_by_severity: Record<string, number>;
  value_at_risk_by_owner: Record<string, number>;
  value_at_risk_by_customer: Record<string, number>;
  unique_value_at_risk_inr?: number;
  december_unique_value_at_risk_inr?: number;
  raw_row_sum_inr?: number;
  reconciliation: {
    inbox_total: number;
    inbox_unique_keys: number;
    engine_blockers_total: number;
    matched_count: number;
    exact_stage_match_count: number;
    inbox_only_count: number;
    engine_only_count: number;
    inbox_only_by_stage: Record<string, number>;
    engine_only_by_stage: Record<string, number>;
    explanation: string;
  };
  items: InboxItem[];
}
