import { useState } from "react";
import {
  Bar,
  CartesianGrid,
  ComposedChart,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { ChaseAction, DashboardResponse } from "../types/api";
import { fmtInr, fmtPct, fmtUnits } from "../utils/format";
import { StatusBadge } from "./StatusBadge";

interface Props {
  data: DashboardResponse;
  onDrillDay: (day: string) => void;
  onDrillOrder: (soId: string) => void;
  onDrillProduct: (fgCode: string) => void;
  onGoChase: () => void;
  onSendActionToSim: (action: ChaseAction) => void;
  onGoDataTrust: () => void;
}

export function OverviewView({
  data,
  onDrillDay,
  onDrillOrder,
  onDrillProduct,
  onGoChase,
  onSendActionToSim,
  onGoDataTrust,
}: Props) {
  const [subTab, setSubTab] = useState<"orders" | "products" | "days">("orders");
  const m = data.metrics;
  const pi = data.plan_integrity;

  const chartData = data.days.map((d) => ({
    day: d.build_date.slice(5),
    fullDate: d.build_date,
    planned: d.metrics.planned_units,
    expected: d.metrics.expected_units,
    today: d.metrics.can_build_today_units ?? 0,
    isPast: d.is_past,
  }));

  return (
    <div className="space-y-6">
      {/* Headline CEO Answer */}
      <div className="rounded-2xl border border-black/10 bg-[#1A1A1A] p-6 text-[#F7F7F5] shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <span className="text-xs font-semibold uppercase tracking-widest text-[#D4A574]">
            CEO Morning Answer · As of {data.as_of} · Plan {data.month}
          </span>
          <button
            onClick={onGoDataTrust}
            className={`rounded-full border px-3 py-1 text-xs font-semibold transition ${
              data.confidence.level === "High"
                ? "border-emerald-400/40 bg-emerald-950/60 text-emerald-200"
                : data.confidence.level === "Medium"
                ? "border-amber-400/40 bg-amber-950/60 text-amber-200"
                : "border-red-400/40 bg-red-950/60 text-red-200"
            }`}
          >
            Data Confidence: {data.confidence.level} ({data.confidence.score_pct}%)
          </button>
        </div>

        <h2 className="mt-2 text-2xl font-semibold tracking-tight sm:text-3xl">
          {data.headline_sentence}
        </h2>

        {/* 3 Core Numbers */}
        <div className="mt-6 grid grid-cols-1 gap-4 md:grid-cols-4">
          <div className="rounded-xl border border-white/10 bg-white/5 p-4">
            <div className="text-xs uppercase tracking-wider text-neutral-400">
              1. Can build today (physical passed stock)
            </div>
            <div className="mt-1 text-3xl font-bold tabular-nums text-white">
              {m.can_build_today_pct !== null ? fmtPct(m.can_build_today_pct) : "Unknown"}
            </div>
            <div className="mt-1 text-sm text-neutral-300 tabular-nums">
              {m.can_build_today_units !== null
                ? `${fmtUnits(m.can_build_today_units)} / ${fmtUnits(m.planned_units)} units`
                : "No inventory snapshot <= as_of"}
            </div>
          </div>

          <div className="rounded-xl border-2 border-[#C45C26] bg-[#C45C26]/15 p-4">
            <div className="text-xs uppercase tracking-wider text-[#F2DBCC]">
              2. Expected by build date (risk-adjusted)
            </div>
            <div className="mt-1 text-3xl font-bold tabular-nums text-white">
              {fmtPct(m.expected_pct)}
            </div>
            <div className="mt-1 text-sm text-[#F2DBCC] tabular-nums">
              {fmtUnits(m.expected_units)} / {fmtUnits(m.planned_units)} units
            </div>
          </div>

          <div className="rounded-xl border border-white/10 bg-white/5 p-4">
            <div className="text-xs uppercase tracking-wider text-neutral-400">
              3. Monte Carlo Range (P10–P90)
            </div>
            <div className="mt-1 text-3xl font-bold tabular-nums text-white">
              {fmtPct(m.low_pct)} – {fmtPct(m.high_pct)}
            </div>
            <div className="mt-1 text-sm text-neutral-300 tabular-nums">
              {fmtUnits(m.low_units)} – {fmtUnits(m.high_units)} units (truck-correlated)
            </div>
          </div>

          <div className="rounded-xl border border-white/10 bg-white/5 p-4">
            <div className="text-xs uppercase tracking-wider text-neutral-400">
              Customer Value at Risk
            </div>
            <div className="mt-1 text-3xl font-bold tabular-nums text-amber-300">
              {fmtInr(m.value_at_risk_inr)}
            </div>
            <div className="mt-1 text-xs text-neutral-300">
              {m.has_unknown_price
                ? `+ ${fmtUnits(m.unknown_price_units)} units with Unknown price`
                : `Out of ${fmtInr(m.planned_value_inr)} total plan value`}
            </div>
          </div>
        </div>

        {/* Already Built vs Remaining Forecast Breakdown */}
        <div className="mt-4 flex flex-wrap items-center gap-x-6 gap-y-2 border-t border-white/10 pt-3 text-sm text-neutral-300">
          <span>
            <strong className="text-white">Already built against {data.month} plan:</strong>{" "}
            {fmtUnits(data.past_built_against_plan)} / {fmtUnits(data.past_planned_units)} past-day units
          </span>
          {data.carryover_catchup_built > 0 && (
            <span>
              <strong className="text-amber-300">+ Catch-up for prior months:</strong>{" "}
              {fmtUnits(data.carryover_catchup_built)} units built before {data.as_of}
            </span>
          )}
          <span>
            <strong className="text-white">Remaining planned ({data.as_of}+):</strong>{" "}
            {fmtUnits(data.future_expected_units)} expected / {fmtUnits(data.future_planned_units)} units
          </span>
        </div>
      </div>

      {/* Plan Integrity Honest Score Banner */}
      {(pi.deferred_out_units > 0 || pi.carried_over_units > 0 || pi.cancelled_so_units > 0) && (
        <div className="rounded-xl border border-[#C45C26]/30 bg-[#F2DBCC]/50 p-4 text-[#5a2a10]">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <div className="text-xs font-bold uppercase tracking-wider text-[#A84B1F]">
                Plan Integrity Check · Reported vs Honest Score
              </div>
              <p className="mt-1 text-sm font-medium">{pi.explanation}</p>
            </div>
            <div className="flex items-center gap-4 text-right tabular-nums">
              <div>
                <div className="text-xs text-[#A84B1F]">Reported Score</div>
                <div className="text-xl font-bold">{fmtPct(pi.reported_score_pct)}</div>
              </div>
              <div className="text-xl font-bold">→</div>
              <div>
                <div className="text-xs text-[#A84B1F]">Honest Score</div>
                <div className="text-2xl font-bold text-[#A84B1F]">{fmtPct(pi.honest_score_pct)}</div>
              </div>
            </div>
          </div>
          <div className="mt-2 flex flex-wrap gap-3 text-xs font-medium">
            <span className="rounded-md bg-white/70 px-2.5 py-1">
              Deferred out to next month: {fmtUnits(pi.deferred_out_units)} units ({pi.deferred_out_lines} lines)
            </span>
            <span className="rounded-md bg-white/70 px-2.5 py-1">
              Carried over past due date: {fmtUnits(pi.carried_over_units)} units ({pi.carried_over_lines} lines)
            </span>
            {pi.cancelled_so_units > 0 && (
              <span className="rounded-md bg-red-100 px-2.5 py-1 text-red-900">
                Cancelled SO still in plan: {fmtUnits(pi.cancelled_so_units)} units ({pi.cancelled_so_lines} lines)
              </span>
            )}
          </div>
        </div>
      )}

      {/* Daily Spread Chart + Top 3 Things to Chase */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="rounded-2xl border border-black/10 bg-white p-5 shadow-sm lg:col-span-2">
          <div className="mb-3 flex items-center justify-between">
            <div>
              <h3 className="text-lg font-semibold">Daily Plan Spread & Readiness</h3>
              <p className="text-xs text-neutral-500">
                Click any day bar to drill into orders, products, and missing parts for that date.
              </p>
            </div>
            <span className="text-xs text-neutral-500 tabular-nums">
              Total: {fmtUnits(m.planned_units)} planned units
            </span>
          </div>
          <div className="h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart
                data={chartData}
                onClick={(st) => {
                  const p = st?.activePayload?.[0]?.payload;
                  if (p?.fullDate) onDrillDay(p.fullDate);
                }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#E7E5E4" />
                <XAxis dataKey="day" tick={{ fontSize: 12 }} />
                <YAxis tick={{ fontSize: 12 }} />
                <Tooltip
                  formatter={(value: any, name: string) => [fmtUnits(Number(value)), name]}
                  labelFormatter={(l) => `Build Date: ${data.month}-${String(l).slice(3)}`}
                />
                <Legend />
                <Bar dataKey="planned" name="Planned Units" fill="#E7E5E4" radius={[4, 4, 0, 0]} />
                <Bar dataKey="expected" name="Expected / Built" fill="#C45C26" radius={[4, 4, 0, 0]} />
                <Bar dataKey="today" name="Can Build Today" fill="#3D7A3D" radius={[4, 4, 0, 0]} />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Top 3 Things to Chase */}
        <div className="rounded-2xl border border-black/10 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between">
            <h3 className="text-lg font-semibold">Top 3 Things to Chase</h3>
            <button
              onClick={onGoChase}
              className="text-xs font-semibold text-[#C45C26] hover:underline"
            >
              View all →
            </button>
          </div>
          <p className="mt-0.5 text-xs text-neutral-500">
            Ranked by INR unlocked × urgency × recoverability
          </p>
          <div className="mt-4 space-y-3">
            {data.top_actions.slice(0, 3).map((act) => (
              <div
                key={act.action_id}
                className="rounded-xl border border-black/10 bg-[#F7F7F5] p-3.5"
              >
                <div className="flex items-start justify-between gap-2">
                  <span className="inline-flex items-center rounded-md bg-[#1A1A1A] px-2 py-0.5 text-xs font-bold text-white">
                    #{act.rank} · {act.action_type}
                  </span>
                  <span className="text-xs font-semibold text-[#C45C26] tabular-nums">
                    +{fmtUnits(act.units_unlocked)} units
                  </span>
                </div>
                <div className="mt-1.5 text-sm font-semibold text-[#1A1A1A]">{act.title}</div>
                <div className="mt-1 flex flex-wrap items-center justify-between gap-2 text-xs text-neutral-600">
                  <span>
                    Owner: <strong className="text-[#1A1A1A]">{act.owner}</strong> ({act.owner_role})
                  </span>
                  <span className="font-semibold text-emerald-800 tabular-nums">
                    {fmtInr(act.value_unlocked_inr)}
                  </span>
                </div>
                <button
                  onClick={() => onSendActionToSim(act)}
                  className="mt-2 text-xs font-semibold text-[#C45C26] hover:underline"
                >
                  Test in What-If Simulator →
                </button>
              </div>
            ))}
            {data.top_actions.length === 0 && (
              <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900">
                No open blockers detected for future builds in {data.month}.
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Reconciled Breakdown Table: Orders / Products / Days */}
      <div className="rounded-2xl border border-black/10 bg-white p-5 shadow-sm">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex gap-2">
            {(["orders", "products", "days"] as const).map((t) => (
              <button
                key={t}
                onClick={() => setSubTab(t)}
                className={`rounded-lg px-3.5 py-1.5 text-sm font-semibold capitalize transition ${
                  subTab === t
                    ? "bg-[#1A1A1A] text-white"
                    : "bg-[#F0F0F0] text-neutral-700 hover:bg-neutral-200"
                }`}
              >
                By {t} ({t === "orders" ? data.orders.length : t === "products" ? data.products.length : data.days.length})
              </button>
            ))}
          </div>
          <div className="text-xs text-neutral-500 tabular-nums">
            Reconciles 100% to {fmtUnits(m.expected_units)} / {fmtUnits(m.planned_units)} units
          </div>
        </div>

        <div className="overflow-x-auto">
          {subTab === "orders" && (
            <table className="w-full text-left text-sm">
              <thead className="border-b border-black/10 text-xs uppercase text-neutral-500">
                <tr>
                  <th className="py-2.5 pr-3">Order</th>
                  <th className="py-2.5 pr-3">Customer</th>
                  <th className="py-2.5 pr-3">Due</th>
                  <th className="py-2.5 pr-3 text-right">Planned</th>
                  <th className="py-2.5 pr-3 text-right">Today</th>
                  <th className="py-2.5 pr-3 text-right">Expected</th>
                  <th className="py-2.5 pr-3 text-right">Value at Risk</th>
                  <th className="py-2.5 pr-3">Status</th>
                  <th className="py-2.5">Why</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-black/5">
                {data.orders.map((o) => (
                  <tr
                    key={o.so_id}
                    onClick={() => onDrillOrder(o.so_id)}
                    className="cursor-pointer hover:bg-[#F7F7F5]"
                  >
                    <td className="py-2.5 pr-3 font-mono font-semibold text-[#C45C26]">{o.so_id}</td>
                    <td className="py-2.5 pr-3">{o.customer_name}</td>
                    <td className="py-2.5 pr-3 tabular-nums text-neutral-600">{o.due_date}</td>
                    <td className="py-2.5 pr-3 text-right tabular-nums">{fmtUnits(o.metrics.planned_units)}</td>
                    <td className="py-2.5 pr-3 text-right tabular-nums">{fmtUnits(o.metrics.can_build_today_units)}</td>
                    <td className="py-2.5 pr-3 text-right font-semibold tabular-nums">
                      {fmtUnits(o.metrics.expected_units)} ({fmtPct(o.metrics.expected_pct)})
                    </td>
                    <td className="py-2.5 pr-3 text-right tabular-nums">
                      {o.metrics.has_unknown_price && o.metrics.value_at_risk_inr === null
                        ? "Unknown"
                        : fmtInr(o.metrics.value_at_risk_inr)}
                    </td>
                    <td className="py-2.5 pr-3">
                      <StatusBadge pct={o.metrics.expected_pct} blocker={o.primary_blocker} />
                    </td>
                    <td className="py-2.5 text-xs text-neutral-600 max-w-md">{o.why_sentence}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          {subTab === "products" && (
            <table className="w-full text-left text-sm">
              <thead className="border-b border-black/10 text-xs uppercase text-neutral-500">
                <tr>
                  <th className="py-2.5 pr-3">Product</th>
                  <th className="py-2.5 pr-3">Name</th>
                  <th className="py-2.5 pr-3">BOM</th>
                  <th className="py-2.5 pr-3 text-right">Planned</th>
                  <th className="py-2.5 pr-3 text-right">Expected</th>
                  <th className="py-2.5 pr-3 text-right">Value at Risk</th>
                  <th className="py-2.5 pr-3">Status</th>
                  <th className="py-2.5">Why</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-black/5">
                {data.products.map((p) => (
                  <tr
                    key={p.fg_code}
                    onClick={() => onDrillProduct(p.fg_code)}
                    className="cursor-pointer hover:bg-[#F7F7F5]"
                  >
                    <td className="py-2.5 pr-3 font-mono font-semibold text-[#C45C26]">{p.fg_code}</td>
                    <td className="py-2.5 pr-3">{p.fg_name}</td>
                    <td className="py-2.5 pr-3 text-xs">{p.bom_approved ? "Approved" : "Pending"}</td>
                    <td className="py-2.5 pr-3 text-right tabular-nums">{fmtUnits(p.metrics.planned_units)}</td>
                    <td className="py-2.5 pr-3 text-right font-semibold tabular-nums">
                      {fmtUnits(p.metrics.expected_units)} ({fmtPct(p.metrics.expected_pct)})
                    </td>
                    <td className="py-2.5 pr-3 text-right tabular-nums">{fmtInr(p.metrics.value_at_risk_inr)}</td>
                    <td className="py-2.5 pr-3">
                      <StatusBadge pct={p.metrics.expected_pct} blocker={p.primary_blocker} />
                    </td>
                    <td className="py-2.5 text-xs text-neutral-600 max-w-md">{p.why_sentence}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          {subTab === "days" && (
            <table className="w-full text-left text-sm">
              <thead className="border-b border-black/10 text-xs uppercase text-neutral-500">
                <tr>
                  <th className="py-2.5 pr-3">Build Date</th>
                  <th className="py-2.5 pr-3">Period</th>
                  <th className="py-2.5 pr-3 text-right">Planned</th>
                  <th className="py-2.5 pr-3 text-right">Expected / Built</th>
                  <th className="py-2.5 pr-3 text-right">Range</th>
                  <th className="py-2.5 pr-3">Status</th>
                  <th className="py-2.5">Why</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-black/5">
                {data.days.map((d) => (
                  <tr
                    key={d.build_date}
                    onClick={() => onDrillDay(d.build_date)}
                    className="cursor-pointer hover:bg-[#F7F7F5]"
                  >
                    <td className="py-2.5 pr-3 font-mono font-semibold text-[#C45C26]">{d.build_date}</td>
                    <td className="py-2.5 pr-3 text-xs">{d.is_past ? "Past (Actual)" : "Future (Forecast)"}</td>
                    <td className="py-2.5 pr-3 text-right tabular-nums">{fmtUnits(d.metrics.planned_units)}</td>
                    <td className="py-2.5 pr-3 text-right font-semibold tabular-nums">
                      {fmtUnits(d.metrics.expected_units)} ({fmtPct(d.metrics.expected_pct)})
                    </td>
                    <td className="py-2.5 pr-3 text-right text-xs tabular-nums">
                      {fmtUnits(d.metrics.low_units)}–{fmtUnits(d.metrics.high_units)}
                    </td>
                    <td className="py-2.5 pr-3">
                      <StatusBadge pct={d.metrics.expected_pct} blocker={d.primary_blocker} />
                    </td>
                    <td className="py-2.5 text-xs text-neutral-600 max-w-md">{d.why_sentence}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
}
