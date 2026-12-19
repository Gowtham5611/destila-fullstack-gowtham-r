import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import App from "../App";
import { fmtInr, statusMeta } from "../utils/format";

const mockDashboard = {
  as_of: "2026-12-15",
  month: "2026-12",
  available_months: ["2026-10", "2026-11", "2026-12", "2027-01"],
  headline_sentence:
    "About 32% of 2026-12's plan (likely range 28–34%) can be built on time. This month's plan: Rs 15.45 Cr of customer orders at risk.",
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
    score_pct: 82,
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

function relativeLuminance(hex: string) {
  const c = hex.replace("#", "");
  const rgb = [0, 2, 4].map((i) => {
    const v = parseInt(c.slice(i, i + 2), 16) / 255;
    return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
}

function contrastRatio(hex1: string, hex2: string) {
  const l1 = relativeLuminance(hex1);
  const l2 = relativeLuminance(hex2);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

describe("Formatters, StatusBadge, Contrast & App Smoke Tests", () => {
  it("formats INR consistently in Cr >= 1 Cr and L below", () => {
    expect(fmtInr(112_600_000)).toBe("Rs 11.26 Cr");
    expect(fmtInr(8_240_000)).toBe("Rs 82.4 L");
    expect(fmtInr(null)).toBe("Unknown");
  });

  it("never marks a short row as Ready and includes % in badgeText", () => {
    const shortHighPct = statusMeta(85, "Short on RM-XYZ", 100, 85);
    expect(shortHighPct.label).not.toBe("Ready");
    expect(shortHighPct.badgeText).toContain("85%");

    const fullyReady = statusMeta(100, "Ready", 100, 100);
    expect(fullyReady.label).toBe("Ready");
    expect(fullyReady.badgeText).toBe("Ready · 100%");
  });

  it("meets WCAG AA (>= 4.5:1) contrast for both light and dark tokens", () => {
    // Light theme tokens
    expect(contrastRatio("#1a1a1a", "#ffffff")).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio("#525252", "#ffffff")).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio("#a34317", "#ffffff")).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio("#ffffff", "#b84f1e")).toBeGreaterThanOrEqual(4.5);
    // Dark theme tokens
    expect(contrastRatio("#f4f4f1", "#1a1c20")).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio("#b3b7c0", "#1a1c20")).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio("#ff9a66", "#1a1c20")).toBeGreaterThanOrEqual(4.5);
  });

  it("renders headline readiness numbers, top chase item, and theme toggle", async () => {
    globalThis.fetch = vi.fn().mockImplementation(async (url: string) => {
      if (url.includes("/readiness/trend")) {
        return {
          ok: true,
          json: async () => ({
            as_of: "2026-12-15",
            month: "2026-12",
            is_plan_final: true,
            omitted_reason: null,
            headline_expected_pct: 31.7,
            points: [
              { as_of: "2026-12-07", label: "07 Dec", expected_pct: 29.5, expected_units: 7450, planned_units: 25250, can_build_today_pct: 18.2, is_selected: false },
              { as_of: "2026-12-14", label: "14 Dec", expected_pct: 31.0, expected_units: 7828, planned_units: 25250, can_build_today_pct: 19.0, is_selected: false },
              { as_of: "2026-12-15", label: "15 Dec", expected_pct: 31.7, expected_units: 8001, planned_units: 25250, can_build_today_pct: 19.3, is_selected: true },
            ],
          }),
        } as any;
      }
      if (url.includes("/backtest")) {
        return {
          ok: true,
          json: async () => ({
            november: {
              models: [
                { model_name: "v2 (Calibrated)", predicted_pct: 47.6, actual_pct: 54.0 },
              ],
            },
          }),
        } as any;
      }
      if (url.includes("/diff")) {
        return {
          ok: true,
          json: async () => ({
            from_as_of: "2026-12-14",
            to_as_of: "2026-12-15",
            month: "2026-12",
            from_metrics: mockDashboard.metrics,
            to_metrics: mockDashboard.metrics,
            score_delta_pts: 0.4,
            units_delta: 100,
            value_at_risk_delta_inr: -1200000,
            pos_arrived_or_cleared: [],
            pos_slipped: [],
            blockers_cleared: [],
            blockers_appeared: [],
            new_top_actions: [],
          }),
        } as any;
      }
      if (url.includes("/allocation-compare")) {
        return {
          ok: true,
          json: async () => ({
            as_of: "2026-12-15",
            month: "2026-12",
            earliest_due_date: mockDashboard.metrics,
            highest_value_first: mockDashboard.metrics,
            delta_units: 0,
            delta_pct_pts: 0,
            risk_reduced_inr: 0,
            orders_gained: 0,
            orders_lost: 0,
            order_diffs: [],
            why_policy_matters: "Shared stock policy comparison",
          }),
        } as any;
      }
      return {
        ok: true,
        json: async () => mockDashboard,
      } as any;
    });

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <App />
      </QueryClientProvider>
    );

    await waitFor(() => {
      expect(screen.getByText(/About 32% of 2026-12's plan/i)).toBeInTheDocument();
      expect(screen.getByTestId("track-record-badge")).toBeInTheDocument();
    });
    expect(screen.getByText(/Manish Gupta/i)).toBeInTheDocument();
    expect(screen.getByText(/1\. Can build today/i)).toBeInTheDocument();
    expect(screen.getByText(/2\. Expected by build date/i)).toBeInTheDocument();
    expect(screen.getByText(/3\. Likely range/i)).toBeInTheDocument();

    const themeBtn = screen.getAllByRole("button", { name: /Switch color theme/i })[0];
    fireEvent.click(themeBtn);
    expect(["light", "dark"]).toContain(document.documentElement.dataset.theme);
  });
});
