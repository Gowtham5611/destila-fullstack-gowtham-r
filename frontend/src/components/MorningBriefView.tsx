import { useQuery } from "@tanstack/react-query";
import { api } from "../api/client";
import type { ChaseAction, DashboardResponse, OrderSummary } from "../types/api";
import { fmtInr, fmtPct, fmtUnits, plainActionType } from "../utils/format";
import { ErrorRetryCard, SkeletonCards, SkeletonTable } from "./QueryState";

interface Props {
  dashboard: DashboardResponse;
  onInspectOrder: (soId: string) => void;
  onGoChase: () => void;
}

export function MorningBriefView({ dashboard, onInspectOrder, onGoChase }: Props) {
  const prevDay = (() => {
    const dt = new Date(`${dashboard.as_of}T00:00:00Z`);
    dt.setUTCDate(dt.getUTCDate() - 1);
    return dt.toISOString().slice(0, 10);
  })();

  const actionsQuery = useQuery({
    queryKey: ["actions", dashboard.as_of, dashboard.month, "brief"],
    queryFn: () => api.getActions(dashboard.as_of, dashboard.month, 10, 0),
  });

  const diffQuery = useQuery({
    queryKey: ["diff", prevDay, dashboard.as_of, dashboard.month],
    queryFn: () => api.getDiff(prevDay, dashboard.as_of, dashboard.month),
    enabled: Boolean(dashboard.as_of && dashboard.month),
  });

  if (actionsQuery.isLoading) {
    return (
      <div className="space-y-4">
        <SkeletonCards count={3} />
        <SkeletonTable rows={5} />
      </div>
    );
  }
  if (actionsQuery.isError) {
    return <ErrorRetryCard title="Could not load Morning Brief" error={actionsQuery.error} onRetry={() => void actionsQuery.refetch()} />;
  }

  const m = dashboard.metrics;
  const top5: ChaseAction[] = (actionsQuery.data?.actions || dashboard.top_actions || []).slice(0, 5);
  const safeOrders: OrderSummary[] = dashboard.orders.filter((o) => Boolean(o.safe_to_promise_date));

  const custRiskMap = new Map<string, { customer: string; risk: number; orders: number }>();
  for (const o of dashboard.orders) {
    const risk = o.metrics.value_at_risk_inr ?? 0;
    if (risk <= 0) continue;
    const prev = custRiskMap.get(o.customer_name) || { customer: o.customer_name, risk: 0, orders: 0 };
    prev.risk += risk;
    prev.orders += 1;
    custRiskMap.set(o.customer_name, prev);
  }
  const top3Customers = [...custRiskMap.values()].sort((a, b) => b.risk - a.risk).slice(0, 3);

  return (
    <div className="space-y-5">
      {/* Header & Print / Download PDF Button */}
      <div className="surface-card rounded-2xl p-6 shadow-sm space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <span className="text-xs font-bold uppercase tracking-widest" style={{ color: "var(--accent-text)" }}>
              CEO Morning Brief · Plan {dashboard.month} · As of {dashboard.as_of}
            </span>
            <h1 className="text-2xl font-bold mt-1 leading-snug">{dashboard.headline_sentence}</h1>
          </div>
          <button
            type="button"
            onClick={() => window.print()}
            className="focus-ring no-print min-h-[42px] rounded-xl px-4 py-2 text-sm font-semibold text-white"
            style={{ backgroundColor: "var(--accent)" }}
          >
            Download PDF
          </button>
        </div>

        {/* Exact 3 Key Numbers */}
        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          <div className="surface-subtle rounded-xl p-4">
            <div className="text-xs font-semibold uppercase" style={{ color: "var(--text-muted)" }}>1. Can build today</div>
            <div className="mt-1 text-3xl font-bold tabular-nums">
              {m.can_build_today_pct !== null ? fmtPct(m.can_build_today_pct) : "Unknown"}
            </div>
            <div className="text-sm tabular-nums" style={{ color: "var(--text-muted)" }}>
              {m.can_build_today_units !== null ? `${fmtUnits(m.can_build_today_units)} / ${fmtUnits(m.planned_units)} units` : "No stock snapshot"}
            </div>
          </div>
          <div className="rounded-xl border-2 p-4" style={{ borderColor: "var(--accent)", backgroundColor: "var(--accent-soft)", color: "var(--accent-soft-ink)" }}>
            <div className="text-xs font-semibold uppercase">2. Expected by build date</div>
            <div data-testid="brief-expected-pct" className="mt-1 text-3xl font-bold tabular-nums">
              {fmtPct(m.expected_pct)}
            </div>
            <div className="text-sm tabular-nums">
              {fmtUnits(m.expected_units)} / {fmtUnits(m.planned_units)} units · At risk: <strong>{fmtInr(m.value_at_risk_inr)}</strong>
            </div>
          </div>
          <div className="surface-subtle rounded-xl p-4">
            <div className="text-xs font-semibold uppercase" style={{ color: "var(--text-muted)" }}>3. Likely range</div>
            <div className="mt-1 text-3xl font-bold tabular-nums">
              {fmtPct(m.low_pct)} – {fmtPct(m.high_pct)}
            </div>
            <div className="text-sm tabular-nums" style={{ color: "var(--text-muted)" }}>
              {fmtUnits(m.low_units)} – {fmtUnits(m.high_units)} units
            </div>
          </div>
        </div>
      </div>

      {/* Question 2: Top 5 Actions + Owners + Units */}
      <div className="surface-card rounded-2xl p-5 shadow-sm space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-semibold">What Should We Chase First? (Top 5 Actions)</h2>
          <button
            type="button"
            onClick={onGoChase}
            className="focus-ring no-print min-h-[36px] rounded-lg border px-3 py-1 text-sm font-semibold"
            style={{ borderColor: "var(--border-hair)" }}
          >
            Open Full Chase List →
          </button>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b text-sm uppercase" style={{ borderColor: "var(--border-hair)", color: "var(--text-muted)" }}>
              <tr>
                <th className="py-2 pr-3">Rank</th>
                <th className="py-2 pr-3">Action</th>
                <th className="py-2 pr-3">Owner</th>
                <th className="py-2 pr-3 text-right">Units Unlocked</th>
                <th className="py-2 text-right">Customer Value Unlocked</th>
              </tr>
            </thead>
            <tbody className="divide-y" style={{ borderColor: "var(--border-hair)" }}>
              {top5.map((a) => (
                <tr key={a.action_id}>
                  <td className="py-2.5 pr-3 font-mono font-bold">#{a.rank}</td>
                  <td className="py-2.5 pr-3">
                    <span className="font-semibold">{plainActionType(a.action_type)}:</span> {a.title}
                  </td>
                  <td className="py-2.5 pr-3 font-semibold">{a.owner}</td>
                  <td className="py-2.5 pr-3 text-right font-bold tabular-nums" style={{ color: "var(--accent-text)" }}>
                    +{fmtUnits(a.units_unlocked)}
                  </td>
                  <td className="py-2.5 text-right font-semibold tabular-nums" style={{ color: "var(--ok)" }}>
                    {fmtInr(a.value_unlocked_inr)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Changed Since Yesterday + Top 3 At-Risk Customers */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <div className="surface-card rounded-2xl p-5 shadow-sm space-y-2.5">
          <h2 className="text-lg font-semibold">What Changed Since Yesterday ({prevDay} → {dashboard.as_of})</h2>
          {diffQuery.data ? (
            <div className="space-y-2 text-sm">
              <div className="grid grid-cols-3 gap-2 text-center">
                <div className="surface-subtle rounded-xl p-2.5">
                  <div className="text-xs" style={{ color: "var(--text-muted)" }}>Score Change</div>
                  <div className="font-bold tabular-nums">
                    {Number(diffQuery.data.score_delta_pts ?? 0) >= 0 ? "+" : ""}
                    {Number(diffQuery.data.score_delta_pts ?? 0).toFixed(2)} pts
                  </div>
                </div>
                <div className="surface-subtle rounded-xl p-2.5">
                  <div className="text-xs" style={{ color: "var(--text-muted)" }}>Units Delta</div>
                  <div className="font-bold tabular-nums">
                    {diffQuery.data.units_delta >= 0 ? "+" : ""}
                    {fmtUnits(diffQuery.data.units_delta)}
                  </div>
                </div>
                <div className="surface-subtle rounded-xl p-2.5">
                  <div className="text-xs" style={{ color: "var(--text-muted)" }}>POs Slipped / Cleared</div>
                  <div className="font-bold tabular-nums">
                    {diffQuery.data.pos_slipped?.length ?? 0} / {diffQuery.data.pos_arrived_or_cleared?.length ?? 0}
                  </div>
                </div>
              </div>
              <p className="text-sm" style={{ color: "var(--text-muted)" }}>
                Cleared blockers: {diffQuery.data.blockers_cleared?.length ?? 0} · New blockers: {diffQuery.data.blockers_appeared?.length ?? 0}.
              </p>
            </div>
          ) : (
            <div className="text-sm" style={{ color: "var(--text-muted)" }}>Comparing daily snapshot...</div>
          )}
        </div>

        <div className="surface-card rounded-2xl p-5 shadow-sm space-y-2.5">
          <h2 className="text-lg font-semibold">Top 3 At-Risk Customers ({dashboard.month} Plan)</h2>
          <div className="space-y-2 text-sm">
            {top3Customers.map((c, idx) => (
              <div key={c.customer} className="surface-subtle rounded-xl px-3.5 py-2.5 flex items-center justify-between">
                <div>
                  <span className="font-mono font-bold mr-2">#{idx + 1}</span>
                  <span className="font-semibold">{c.customer}</span>
                  <span className="ml-2 text-sm" style={{ color: "var(--text-muted)" }}>({c.orders} orders at risk)</span>
                </div>
                <span className="font-bold tabular-nums" style={{ color: "var(--danger)" }}>{fmtInr(c.risk)}</span>
              </div>
            ))}
            {top3Customers.length === 0 && (
              <div className="text-sm" style={{ color: "var(--ok)" }}>No customer orders currently at risk.</div>
            )}
          </div>
        </div>
      </div>

      {/* Orders That Can Safely Be Promised */}
      <div className="surface-card rounded-2xl p-5 shadow-sm space-y-3">
        <h2 className="text-lg font-semibold">Orders That Can Safely Be Promised (&ge;90% Confidence)</h2>
        {safeOrders.length === 0 ? (
          <p className="text-sm" style={{ color: "var(--text-muted)" }}>
            No incomplete orders reach 90% certainty within the 90-day supply window under current PO schedules.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b text-sm uppercase" style={{ borderColor: "var(--border-hair)", color: "var(--text-muted)" }}>
                <tr>
                  <th className="py-2 pr-3">Order</th>
                  <th className="py-2 pr-3">Customer</th>
                  <th className="py-2 pr-3">Order Due Date</th>
                  <th className="py-2 pr-3">Safe-to-Promise Date</th>
                  <th className="py-2 text-right">Planned Units</th>
                </tr>
              </thead>
              <tbody className="divide-y" style={{ borderColor: "var(--border-hair)" }}>
                {safeOrders.map((o) => (
                  <tr key={o.so_id}>
                    <td className="py-2.5 pr-3">
                      <button
                        type="button"
                        onClick={() => onInspectOrder(o.so_id)}
                        className="focus-ring font-mono font-semibold hover:underline"
                        style={{ color: "var(--accent-text)" }}
                      >
                        {o.so_id}
                      </button>
                    </td>
                    <td className="py-2.5 pr-3">{o.customer_name}</td>
                    <td className="py-2.5 pr-3 font-mono tabular-nums">{o.due_date}</td>
                    <td className="py-2.5 pr-3 font-mono font-bold tabular-nums" style={{ color: "var(--ok)" }}>
                      {o.safe_to_promise_date}
                    </td>
                    <td className="py-2.5 text-right tabular-nums">{fmtUnits(o.metrics.planned_units)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
