import { render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import App from "../App";

const mockDashboard = {
  as_of: "2026-12-15",
  month: "2026-12",
  available_months: ["2026-10", "2026-11", "2026-12", "2027-01"],
  headline_sentence: "About 32% of 2026-12's plan (range 28–34%) can be built on time. Rs 1,545.2L of customer orders are at risk.",
  past_built_against_plan: 3470,
  past_planned_units: 10650,
  carryover_catchup_built: 2330,
  future_planned_units: 14600,
  future_expected_units: 4531,
  metrics: {
    planned_units: 25250,
    can_build_today_units: 4877,
    expected_units: 8001,
    low_units: 7057,
    high_units: 8635,
    can_build_today_pct: 19.3,
    expected_pct: 31.7,
    low_pct: 28.0,
    high_pct: 34.2,
    planned_value_inr: 229792429.5,
    value_at_risk_inr: 154520226.0,
    unknown_price_units: 800,
    has_unknown_price: true,
  },
  plan_integrity: {
    reported_score_pct: 31.7,
    honest_score_pct: 27.0,
    reported_planned_units: 25250,
    deferred_out_units: 4350,
    deferred_out_lines: 41,
    carried_over_units: 4150,
    carried_over_lines: 40,
    cancelled_so_units: 300,
    cancelled_so_lines: 3,
    active_so_score_pct: 32.1,
    carryover_catchup_built_units: 2330,
    explanation: "4,350 units deferred into 2027-01.",
  },
  confidence: {
    level: "Medium",
    score_pct: 75,
    snapshot_date: "2026-12-15",
    has_snapshot: true,
    unknown_price_lines: 4,
    pending_bom_lines: 6,
    waiting_iqc_receipts: 12,
    unapproved_open_pos: 28,
    summary: "Stock snapshot 2026-12-15",
  },
  days: [],
  orders: [],
  products: [],
  top_actions: [
    {
      action_id: "APPROVE_PO:PO-4785",
      rank: 1,
      action_type: "Approve PO",
      title: "Approve PO-4785",
      target_key: "PO-4785",
      rm_code: "RM-MTR-BLDC",
      rm_name: "BLDC Motor",
      po_id: "PO-4785",
      vendor_id: "V26",
      vendor_name: "Pearl River Motor Works",
      owner: "Manish Gupta",
      owner_role: "Purchase head",
      days_stuck: 25,
      earliest_build_date: "2026-12-16",
      affected_orders_count: 2,
      affected_orders: ["SO-160"],
      units_unlocked: 926,
      readiness_points_unlocked: 3.7,
      value_unlocked_inr: 11993353,
      urgency_weight: 1.5,
      recoverability: 0.9,
      rank_score: 16000000,
      confidence: "High",
      why_ranked: "Unlocks +926 units",
    },
  ],
};

describe("App smoke test", () => {
  it("renders headline readiness numbers and top chase item", async () => {
    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => mockDashboard,
    } as any);

    render(<App />);
    await waitFor(() => {
      expect(screen.getByText(/About 32% of 2026-12's plan/i)).toBeInTheDocument();
    });
    expect(screen.getByText(/Manish Gupta/i)).toBeInTheDocument();
    expect(screen.getByText(/Value Chain Inbox/i)).toBeInTheDocument();
  });
});
