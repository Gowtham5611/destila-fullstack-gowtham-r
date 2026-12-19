import type { TabKey } from "../hooks/useUrlState";

interface Props {
  onNavigateTab: (t: TabKey) => void;
  onStartTour: () => void;
}

const REQ_ROWS: Array<{ req: string; where: string; tab: TabKey; verification: string }> = [
  {
    req: "Readiness score per month, day, order, and product (3 numbers + range)",
    where: "Overview & Drill-Down (/api/dashboard, /api/readiness)",
    tab: "overview",
    verification: "test_reconciliation_across_all_ui_dates + Playwright check",
  },
  {
    req: "Zero-leakage time travel as of any date",
    where: "Header As-Of Date Picker + AsOfRepository",
    tab: "overview",
    verification: "test_strict_as_of_leakage_real_data + test_as_of_masks_future_approval_and_future_qc",
  },
  {
    req: "Explainable part coverage (BOM gate, reserved/free stock, PO, quality check)",
    where: "Drill-Down Part Breakdown (/orders/{id}, /materials/{code})",
    tab: "drilldown",
    verification: "test_engine_math.py (7 invariant unit specs)",
  },
  {
    req: "Ranked chase list with owners, units, and INR unlocked",
    where: "What to Chase + Buyer Call Sheet (/api/actions)",
    tab: "chase",
    verification: "test_counterfactual_incremental_equals_full_rerun",
  },
  {
    req: "Interactive What-If simulator (no-change run equals baseline)",
    where: "What-If Tab (/api/simulate)",
    tab: "simulate",
    verification: "test_simulate_noop_and_action_boost",
  },
  {
    req: "7-level drill-down path Month -> Day -> Order -> Product -> Part -> PO -> Supplier",
    where: "Drill-Down Breadcrumb Explorer",
    tab: "drilldown",
    verification: "Playwright end-to-end 7-level click-through",
  },
  {
    req: "Historical accuracy test (1 Nov & 1 Dec vs simple baseline)",
    where: "Back-Test Tab (/api/backtest) + 03_BACKTEST.md",
    tab: "backtest",
    verification: "test_november_and_december_backtest_out_of_sample",
  },
  {
    req: "Value Chain Inbox (Customer > SO > FG > RM > 7 stages, CEO & Buyer presets)",
    where: "Value Chain Inbox Tab (/api/inbox)",
    tab: "inbox",
    verification: "test_inbox_stage_order + test_inbox_value_not_double_counted_across_parts",
  },
  {
    req: "Data problems surfaced visibly (Unknown, never guessed as 0)",
    where: "Data Trust & Suppliers Tab (/api/data-quality, /api/suppliers)",
    tab: "trust",
    verification: "test_missing_snapshot_is_unknown + test_suppliers_zero_deliveries_honest_none",
  },
  {
    req: "January procurement Start-Now action queue + CEO Morning Brief",
    where: "Start Now (Jan) & Morning Brief Tabs (/api/start-now)",
    tab: "start_now",
    verification: "test_start_now_and_same_truck_evidence + test_lead_time_p90_ignores_future_receipts",
  },
  {
    req: "Shared blockers (top 5 parts & vendors), Deferred-lines list & Monday Readiness Trend",
    where: "What to Chase (Shared blockers) & Overview (Deferred lines + How this month's score moved)",
    tab: "overview",
    verification: "test_extras_shared_blockers_deferred_and_trend",
  },
];

export function AboutView({ onNavigateTab, onStartTour }: Props) {
  return (
    <div className="space-y-5">
      <div className="surface-card rounded-2xl p-6 shadow-sm space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <span className="text-xs font-bold uppercase tracking-wider" style={{ color: "var(--accent-text)" }}>
              About This Build · Submission Date: 20 Dec 2026
            </span>
            <h1 className="text-2xl font-bold mt-1">Destila Factory Readiness Intelligence</h1>
            <p className="text-sm mt-1" style={{ color: "var(--text-muted)" }}>
              Built by Gowtham R for the Destila Full Stack Engineer assessment. Every screen reads directly from one shared zero-leakage score engine so month, day, order, product, chase list, simulator, and brief numbers always agree.
            </p>
          </div>
          <button
            type="button"
            onClick={onStartTour}
            className="focus-ring min-h-[42px] rounded-xl px-4 py-2 text-sm font-semibold text-white"
            style={{ backgroundColor: "var(--accent)" }}
          >
            Launch 6-Step Guided Tour
          </button>
        </div>
      </div>

      <div className="surface-card rounded-2xl p-5 shadow-sm overflow-x-auto">
        <h2 className="text-lg font-semibold mb-3">Requirements Map — Where to See Every Capability</h2>
        <table className="w-full text-left text-sm">
          <thead className="border-b text-sm uppercase" style={{ borderColor: "var(--border-hair)", color: "var(--text-muted)" }}>
            <tr>
              <th className="py-2 pr-3">Requirement</th>
              <th className="py-2 pr-3">Where to See It</th>
              <th className="py-2 pr-3">Automated Proof</th>
              <th className="py-2 text-right">Open</th>
            </tr>
          </thead>
          <tbody className="divide-y" style={{ borderColor: "var(--border-hair)" }}>
            {REQ_ROWS.map((r) => (
              <tr key={r.req}>
                <td className="py-3 pr-3 font-medium">{r.req}</td>
                <td className="py-3 pr-3" style={{ color: "var(--text-muted)" }}>{r.where}</td>
                <td className="py-3 pr-3 font-mono text-sm">{r.verification}</td>
                <td className="py-3 text-right">
                  <button
                    type="button"
                    onClick={() => onNavigateTab(r.tab)}
                    className="focus-ring rounded-lg border px-3 py-1 text-sm font-semibold"
                    style={{ borderColor: "var(--accent)", color: "var(--accent-text)" }}
                  >
                    View →
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
