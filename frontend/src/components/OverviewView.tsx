import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  Bar,
  CartesianGrid,
  ComposedChart,
  Legend,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { api } from "../api/client";
import type { ChaseAction, DashboardResponse } from "../types/api";
import { downloadCsv, fmtInr, fmtPct, fmtUnits, plainActionType } from "../utils/format";
import { InfoPopover } from "./InfoPopover";
import { StatusBadge } from "./StatusBadge";

interface Props {
  data: DashboardResponse;
  onDrillDay: (day: string) => void;
  onDrillOrder: (soId: string) => void;
  onDrillProduct: (fgCode: string) => void;
  onGoChase: () => void;
  onSendActionToSim: (action: ChaseAction) => void;
  onGoDataTrust: () => void;
  onGoBacktest: () => void;
}

export function OverviewView({
  data,
  onDrillDay,
  onDrillOrder,
  onDrillProduct,
  onGoChase,
  onSendActionToSim,
  onGoDataTrust,
  onGoBacktest,
}: Props) {
  const [subTab, setSubTab] = useState<"orders" | "products" | "days">("orders");
  const defaultFrom = (() => {
    const dt = new Date(`${data.as_of}T00:00:00Z`);
    dt.setUTCDate(dt.getUTCDate() - 1);
    return dt.toISOString().slice(0, 10);
  })();
  const [diffFrom, setDiffFrom] = useState(defaultFrom);
  const diffFromActive = diffFrom < data.as_of ? diffFrom : defaultFrom;

  const diffQuery = useQuery({
    queryKey: ["diff", diffFromActive, data.as_of, data.month],
    queryFn: () => api.getDiff(diffFromActive, data.as_of, data.month),
    enabled: Boolean(data.as_of && data.month && diffFromActive !== data.as_of),
  });

  const allocQuery = useQuery({
    queryKey: ["alloc-compare", data.as_of, data.month],
    queryFn: () => api.getAllocationCompare(data.as_of, data.month),
    enabled: Boolean(data.as_of && data.month),
  });

  const backtestQuery = useQuery({
    queryKey: ["backtest", data.as_of],
    queryFn: () => api.getBacktest(data.as_of),
    staleTime: 300_000,
  });
  const novTrack = backtestQuery.data?.november?.models?.find((m: any) =>
    String(m.model_name || "").startsWith("v2")
  );

  const trendQuery = useQuery({
    queryKey: ["readiness-trend", data.as_of, data.month],
    queryFn: () => api.getReadinessTrend(data.as_of, data.month),
    staleTime: 60_000,
  });
  const trendPoints: Array<{
    as_of: string;
    label: string;
    expected_pct: number;
    expected_units: number;
    planned_units: number;
    can_build_today_pct: number | null;
    is_selected: boolean;
  }> = trendQuery.data?.points || [];
  const deferredLines = data.plan_integrity.deferred_out_detail || [];
  const deferredQtySum = deferredLines.reduce((acc, dl) => acc + dl.planned_qty, 0);
  const deferredKnownValSum = deferredLines.reduce((acc, dl) => acc + (dl.value_inr ?? 0), 0);
  const deferredUnknownValCount = deferredLines.filter((dl) => dl.has_unknown_price || dl.value_inr === null).length;

  const m = data.metrics;
  const pi = data.plan_integrity;

  const todayShort = data.as_of.slice(5);
  const chartData = data.days.map((d) => {
    const dt = new Date(`${d.build_date}T00:00:00`);
    const isSunday = dt.getDay() === 0;
    return {
      day: d.build_date.slice(5),
      label: isSunday ? `${d.build_date.slice(8)} (Sun)` : d.build_date.slice(8),
      fullDate: d.build_date,
      planned: d.metrics.planned_units,
      expected: d.metrics.expected_units,
      today: d.metrics.can_build_today_units ?? 0,
      isPast: d.is_past,
    };
  });

  const hasTodayInMonth = chartData.some((d) => d.day === todayShort);

  const exportOverviewCsv = () => {
    downloadCsv(
      `destila_overview_${data.month}_asof_${data.as_of}.csv`,
      ["Order", "Customer", "Due Date", "Planned Units", "Can Build Today", "Expected Units", "Readiness %", "Value at Risk INR", "Why"],
      data.orders.map((o) => [
        o.so_id,
        o.customer_name,
        o.due_date,
        o.metrics.planned_units,
        o.metrics.can_build_today_units,
        o.metrics.expected_units,
        o.metrics.expected_pct,
        o.metrics.value_at_risk_inr,
        o.why_sentence,
      ])
    );
  };

  return (
    <div className="space-y-6">
      {/* ABOVE THE FOLD: Headline + Exactly 3 KPI Cards */}
      <section
        aria-label="Monthly Readiness Headline"
        className="rounded-2xl p-5 sm:p-6 shadow-sm"
        style={{ backgroundColor: "var(--bg-hero)", color: "var(--text-hero)" }}
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <span className="text-xs font-semibold uppercase tracking-widest" style={{ color: "#E5B486" }}>
            This month&apos;s plan ({data.month}) · As of {data.as_of}
          </span>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onGoDataTrust}
              className="focus-ring min-h-[36px] rounded-full border px-3 py-1 text-xs font-semibold transition"
              style={{
                borderColor: "rgba(255,255,255,0.22)",
                backgroundColor: "rgba(255,255,255,0.08)",
                color: "var(--text-hero)",
              }}
            >
              Data Confidence: {data.confidence.level} ({data.confidence.score_pct}%)
            </button>
            {novTrack && (
              <button
                type="button"
                onClick={onGoBacktest}
                data-testid="track-record-badge"
                className="focus-ring min-h-[36px] rounded-full border px-3 py-1 text-xs font-semibold transition"
                style={{
                  borderColor: "rgba(255,255,255,0.22)",
                  backgroundColor: "rgba(255,255,255,0.08)",
                  color: "var(--text-hero)",
                }}
              >
                How reliable is this score? In the 1 Nov test we said {Number(novTrack.predicted_pct).toFixed(1)}%; {Number(novTrack.actual_pct).toFixed(1)}% was built
              </button>
            )}
          </div>
        </div>

        <h1 className="mt-2.5 text-xl font-semibold tracking-tight sm:text-3xl leading-snug">
          {data.headline_sentence}
        </h1>

        {/* Exactly 3 KPI Cards */}
        <div className="mt-5 grid grid-cols-1 gap-4 md:grid-cols-3">
          <div className="rounded-xl border border-white/15 bg-white/5 p-4">
            <div className="text-xs font-semibold uppercase tracking-wider" style={{ color: "var(--text-hero-muted)" }}>
              1. Can build today
            </div>
            <div className="mt-1 text-3xl font-bold tabular-nums">
              {m.can_build_today_pct !== null ? fmtPct(m.can_build_today_pct) : "Unknown"}
            </div>
            <div className="mt-1 text-sm tabular-nums" style={{ color: "var(--text-hero-muted)" }}>
              {m.can_build_today_units !== null
                ? `${fmtUnits(m.can_build_today_units)} / ${fmtUnits(m.planned_units)} units (passed stock only)`
                : "No inventory snapshot on or before this date"}
            </div>
            <div className="mt-2">
              <InfoPopover
                darkSurface
                label="Can build today"
                explanation="Units buildable right now using only physical, quality-passed warehouse stock (plus actual builds already completed before as_of). Unapproved POs and receipts waiting for quality check are excluded."
              />
            </div>
          </div>

          <div
            className="rounded-xl border-2 p-4"
            style={{ borderColor: "var(--accent)", backgroundColor: "rgba(196, 92, 38, 0.18)" }}
          >
            <div className="text-xs font-semibold uppercase tracking-wider" style={{ color: "#FAD4BC" }}>
              2. Expected by build date
            </div>
            <div data-testid="overview-expected-pct" className="mt-1 text-3xl font-bold tabular-nums">{fmtPct(m.expected_pct)}</div>
            <div className="mt-1 text-sm tabular-nums" style={{ color: "#FAD4BC" }}>
              {fmtUnits(m.expected_units)} / {fmtUnits(m.planned_units)} units · At risk:{" "}
              <strong>{fmtInr(m.value_at_risk_inr)}</strong>
            </div>
            {m.has_unknown_price && (
              <div className="mt-0.5 text-xs" style={{ color: "#FCD34D" }}>
                +{fmtUnits(m.unknown_price_units)} units have Unknown price
              </div>
            )}
            <div className="mt-1.5">
              <InfoPopover
                darkSurface
                label="Expected by build date"
                explanation="Completed actuals before as_of plus future lines weighted by each supplier's historical delay distribution (shrunk toward lane average), PO approval status, and quality-check pass rate."
              />
            </div>
          </div>

          <div className="rounded-xl border border-white/15 bg-white/5 p-4">
            <div className="text-xs font-semibold uppercase tracking-wider" style={{ color: "var(--text-hero-muted)" }}>
              3. Likely range
            </div>
            <div className="mt-1 text-3xl font-bold tabular-nums">
              {fmtPct(m.low_pct)} – {fmtPct(m.high_pct)}
            </div>
            <div className="mt-1 text-sm tabular-nums" style={{ color: "var(--text-hero-muted)" }}>
              {fmtUnits(m.low_units)} – {fmtUnits(m.high_units)} units
            </div>
            <div className="mt-2">
              <InfoPopover
                darkSurface
                label="Likely range"
                explanation="80% confidence interval (Monte Carlo P10–P90 across 500 seeded simulations). Parts on the same purchase order share one truck arrival draw so multi-part delays move together."
              />
            </div>
          </div>
        </div>
      </section>

      {/* ABOVE THE FOLD: Top 3 Things to Chase with Owner */}
      <section aria-label="Top 3 actions to chase" className="surface-card rounded-2xl p-5 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-lg font-semibold">Top 3 things to chase first</h2>
            <p className="text-sm" style={{ color: "var(--text-muted)" }}>
              Ranked by customer INR unlocked × urgency × likelihood of recovery.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 no-print">
            <button
              type="button"
              onClick={exportOverviewCsv}
              className="focus-ring min-h-[40px] rounded-xl border px-3 py-1.5 text-xs font-semibold"
              style={{ borderColor: "var(--border-hair)" }}
            >
              Download CSV
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="focus-ring min-h-[40px] rounded-xl border px-3 py-1.5 text-xs font-semibold"
              style={{ borderColor: "var(--border-hair)" }}
            >
              Print / PDF
            </button>
            <button
              type="button"
              onClick={onGoChase}
              className="focus-ring min-h-[40px] rounded-xl px-3.5 py-1.5 text-xs font-semibold text-white"
              style={{ backgroundColor: "var(--accent)" }}
            >
              All chase actions →
            </button>
          </div>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-3">
          {data.top_actions.slice(0, 3).map((act) => (
            <div key={act.action_id} className="surface-subtle rounded-xl border p-4 flex flex-col justify-between" style={{ borderColor: "var(--border-hair)" }}>
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span
                    className="rounded-md px-2 py-0.5 text-xs font-bold text-white"
                    style={{ backgroundColor: "var(--bg-hero)" }}
                  >
                    #{act.rank} · {plainActionType(act.action_type)}
                  </span>
                  <span className="text-sm font-bold tabular-nums" style={{ color: "var(--accent-text)" }}>
                    +{fmtUnits(act.units_unlocked)} units
                  </span>
                </div>
                <div className="mt-2 text-base font-semibold">{act.title}</div>
              </div>
              <div className="mt-3 pt-2 border-t text-sm flex items-center justify-between gap-2" style={{ borderColor: "var(--border-hair)" }}>
                <div>
                  <div>
                    Owner: <strong>{act.owner}</strong>
                  </div>
                  <div className="text-xs font-semibold tabular-nums" style={{ color: "var(--ok)" }}>
                    {fmtInr(act.value_unlocked_inr)} unlocked
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => onSendActionToSim(act)}
                  className="focus-ring no-print min-h-[40px] rounded-lg border px-2.5 py-1 text-xs font-semibold"
                  style={{ borderColor: "var(--accent)", color: "var(--accent-text)" }}
                >
                  Simulate →
                </button>
              </div>
            </div>
          ))}
          {data.top_actions.length === 0 && (
            <div className="md:col-span-3 rounded-xl p-4 text-sm" style={{ backgroundColor: "var(--ok-bg)", color: "var(--ok)" }}>
              No open blockers detected for remaining builds in {data.month}.
            </div>
          )}
        </div>
      </section>

      {/* BELOW THE FOLD: Plan Integrity + Already Built Split */}
      <section aria-label="Plan scope and deferred orders" className="presenter-hide grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="surface-card rounded-2xl p-5">
          <div className="text-xs font-bold uppercase tracking-wider" style={{ color: "var(--text-muted)" }}>
            Completed vs Remaining Forecast ({data.month})
          </div>
          <div className="mt-2 space-y-1.5 text-sm">
            {data.past_planned_units > 0 ? (
              <div>
                Already built against {data.month} plan:{" "}
                <strong className="tabular-nums">
                  {fmtUnits(data.past_built_against_plan)} / {fmtUnits(data.past_planned_units)}
                </strong>{" "}
                past-day units
              </div>
            ) : (
              <div>No scheduled build days in {data.month} before {data.as_of}.</div>
            )}
            {data.carryover_catchup_built > 0 && (
              <div style={{ color: "var(--warn)" }}>
                Prior-month catch-up built before {data.as_of}:{" "}
                <strong className="tabular-nums">{fmtUnits(data.carryover_catchup_built)} units</strong>
              </div>
            )}
            <div>
              Remaining planned ({data.as_of} onward):{" "}
              <strong className="tabular-nums">
                {fmtUnits(data.future_expected_units)} expected / {fmtUnits(data.future_planned_units)} units
              </strong>
            </div>
          </div>
        </div>

        {(pi.deferred_out_units > 0 || pi.carried_over_units > 0 || pi.cancelled_so_units > 0) && (
          <div
            className="rounded-2xl border p-5"
            style={{
              backgroundColor: "var(--accent-soft)",
              borderColor: "var(--accent)",
              color: "var(--accent-soft-ink)",
            }}
          >
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <div className="text-xs font-bold uppercase tracking-wider">
                  Plan Integrity · Score if deferred orders are counted
                </div>
                <p className="mt-1 text-sm">
                  {fmtUnits(pi.deferred_out_units)} units ({pi.deferred_out_lines} lines) due this month were moved to next month&apos;s plan;{" "}
                  {fmtUnits(pi.carried_over_units)} units were carried over from earlier months.
                  {pi.cancelled_so_units > 0 && ` ${fmtUnits(pi.cancelled_so_units)} units belong to cancelled orders.`}
                </p>
              </div>
              <div className="flex items-center gap-3 tabular-nums">
                <div className="text-right">
                  <div className="text-xs">This plan</div>
                  <div className="text-xl font-bold">{fmtPct(pi.reported_score_pct)}</div>
                </div>
                <div className="text-lg font-bold">→</div>
                <div className="text-right">
                  <div className="text-xs">If deferred counted</div>
                  <div className="text-2xl font-bold">{fmtPct(pi.honest_score_pct)}</div>
                </div>
              </div>
            </div>
            {deferredLines.length > 0 && (
              <details data-testid="deferred-lines-details" className="mt-3 pt-3 border-t" style={{ borderColor: "var(--accent)" }}>
                <summary className="cursor-pointer text-sm font-semibold">
                  Show {deferredLines.length} deferred lines ({fmtUnits(deferredQtySum)} units) — is it fair to move a hard build to next month?
                </summary>
                <div className="mt-3 overflow-x-auto rounded-xl border bg-[var(--bg-surface)] p-2" style={{ borderColor: "var(--border-hair)", color: "var(--text-ink)" }}>
                  <table className="w-full text-left text-sm">
                    <thead className="border-b text-sm uppercase" style={{ borderColor: "var(--border-hair)", color: "var(--text-muted)" }}>
                      <tr>
                        <th className="py-2 pr-3">Sales Order</th>
                        <th className="py-2 pr-3">Customer</th>
                        <th className="py-2 pr-3">Original Due</th>
                        <th className="py-2 pr-3">Moved To</th>
                        <th className="py-2 pr-3 text-right">Qty</th>
                        <th className="py-2 text-right">Value</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y" style={{ borderColor: "var(--border-hair)" }}>
                      {deferredLines.map((dl) => (
                        <tr key={dl.plan_line_id}>
                          <td className="py-2 pr-3 font-mono font-semibold whitespace-nowrap">{dl.so_id}</td>
                          <td className="py-2 pr-3">{dl.customer_name}</td>
                          <td className="py-2 pr-3 tabular-nums whitespace-nowrap">{dl.original_due_date}</td>
                          <td className="py-2 pr-3 tabular-nums whitespace-nowrap" style={{ color: "var(--text-muted)" }}>{dl.moved_to_date}</td>
                          <td className="py-2 pr-3 text-right tabular-nums">{fmtUnits(dl.planned_qty)}</td>
                          <td className="py-2 text-right tabular-nums whitespace-nowrap">
                            {dl.has_unknown_price || dl.value_inr === null ? "Unknown" : fmtInr(dl.value_inr)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot className="border-t font-bold" style={{ borderColor: "var(--border-hair)" }}>
                      <tr>
                        <td className="py-2 pr-3" colSpan={4}>
                          Total ({deferredLines.length} lines moved to next month)
                        </td>
                        <td className="py-2 pr-3 text-right tabular-nums">{fmtUnits(deferredQtySum)}</td>
                        <td className="py-2 text-right tabular-nums">
                          {deferredUnknownValCount > 0 && deferredKnownValSum === 0
                            ? "Unknown"
                            : `${fmtInr(deferredKnownValSum)}${deferredUnknownValCount > 0 ? ` (+${deferredUnknownValCount} Unknown)` : ""}`}
                        </td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              </details>
            )}
          </div>
        )}
      </section>

      {/* BELOW THE FOLD: Readiness Trend ("How this month's score moved") */}
      <section aria-label="Readiness trend chart" data-testid="readiness-trend-card" className="presenter-hide surface-card rounded-2xl p-5 shadow-sm">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-lg font-semibold">How this month&apos;s score moved ({data.month})</h3>
            <p className="text-sm" style={{ color: "var(--text-muted)" }}>
              Readiness as of each Monday from the first Monday of {data.month} up to {data.as_of}.
              {trendQuery.data?.omitted_reason && (
                <> <strong>{trendQuery.data.omitted_reason}</strong></>
              )}
            </p>
          </div>
          {trendPoints.length > 0 && (
            <span
              data-testid="trend-final-pct"
              className="surface-subtle rounded-full px-3 py-1 text-sm font-semibold tabular-nums"
            >
              Latest ({trendPoints[trendPoints.length - 1].as_of}): {fmtPct(trendPoints[trendPoints.length - 1].expected_pct)}
            </span>
          )}
        </div>
        {trendPoints.length > 0 ? (
          <div className="h-56 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={trendPoints} margin={{ top: 10, right: 20, left: 4, bottom: 8 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--border-hair)" />
                <XAxis dataKey="label" tick={{ fill: "var(--text-muted)", fontSize: 12 }} />
                <YAxis
                  domain={[0, 100]}
                  tickFormatter={(v) => `${v}%`}
                  tick={{ fill: "var(--text-muted)", fontSize: 12 }}
                  width={44}
                />
                <Tooltip
                  contentStyle={{
                    backgroundColor: "var(--bg-surface)",
                    borderColor: "var(--border-hair)",
                    color: "var(--text-ink)",
                    borderRadius: "10px",
                    fontSize: "13px",
                  }}
                  formatter={(value: any, name: any) =>
                    value === null || value === undefined ? ["Unknown", name] : [`${Number(value).toFixed(1)}%`, name]
                  }
                />
                <Legend wrapperStyle={{ fontSize: "13px" }} />
                <Line
                  type="monotone"
                  dataKey="expected_pct"
                  name="Expected by build date"
                  stroke="var(--accent)"
                  strokeWidth={2.5}
                  dot={{ r: 5 }}
                  activeDot={{ r: 7 }}
                />
                <Line
                  type="monotone"
                  dataKey="can_build_today_pct"
                  name="Can build today"
                  stroke="var(--text-muted)"
                  strokeWidth={2}
                  strokeDasharray="4 4"
                  dot={{ r: 4 }}
                  connectNulls={false}
                />
              </LineChart>
            </ResponsiveContainer>
          </div>
        ) : (
          <div className="text-sm" style={{ color: "var(--text-muted)" }}>
            Loading Monday trend points...
          </div>
        )}
        {trendQuery.data?.is_plan_final && trendPoints.length > 1 && (
          <p className="mt-2 text-xs" style={{ color: "var(--text-muted)" }}>
            Earlier Monday points evaluate the final {data.month} schedule using only data recorded before each Monday (no separate plan-publication date exists in the ERP export).
          </p>
        )}
      </section>

      {/* BELOW THE FOLD: Daily Spread Chart (horizontally scrollable on phones) */}
      <section aria-label="Daily readiness chart" className="surface-card rounded-2xl p-5 shadow-sm">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-lg font-semibold">Daily Plan Spread &amp; Readiness ({data.month})</h3>
            <p className="text-sm" style={{ color: "var(--text-muted)" }}>
              Tap any day bar to inspect orders and parts for that date. Sundays are marked (Sun).
            </p>
          </div>
          <span className="text-sm font-medium tabular-nums" style={{ color: "var(--text-muted)" }}>
            Total: {fmtUnits(m.planned_units)} units
          </span>
        </div>
        <div className="overflow-x-auto pb-2">
          <div className="h-72 min-w-[620px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart
                data={chartData}
                margin={{ top: 18, right: 16, left: 4, bottom: 8 }}
                onClick={(st) => {
                  const p = st?.activePayload?.[0]?.payload;
                  if (p?.fullDate) onDrillDay(p.fullDate);
                }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="var(--chart-grid)" />
                <XAxis dataKey="day" tick={{ fontSize: 12, fill: "var(--text-muted)" }} />
                <YAxis
                  tick={{ fontSize: 12, fill: "var(--text-muted)" }}
                  label={{ value: "Units", angle: -90, position: "insideLeft", fill: "var(--text-muted)", fontSize: 12 }}
                />
                <Tooltip
                  contentStyle={{
                    backgroundColor: "var(--bg-surface)",
                    borderColor: "var(--border-hair)",
                    color: "var(--text-ink)",
                    borderRadius: "10px",
                  }}
                  formatter={(value: any, name: string) => [fmtUnits(Number(value)), name]}
                  labelFormatter={(_, payload) => {
                    const row = payload?.[0]?.payload;
                    return row ? `Build Date: ${row.fullDate}` : "";
                  }}
                />
                <Legend wrapperStyle={{ fontSize: "13px" }} />
                {hasTodayInMonth && (
                  <ReferenceLine
                    x={todayShort}
                    stroke="var(--accent)"
                    strokeWidth={2}
                    strokeDasharray="4 4"
                    label={{ value: "Today", position: "top", fill: "var(--accent)", fontSize: 12, fontWeight: 700 }}
                  />
                )}
                <Bar dataKey="planned" name="Planned Units" fill="var(--chart-bar-muted)" radius={[4, 4, 0, 0]} />
                <Bar dataKey="expected" name="Expected / Built" fill="var(--accent)" radius={[4, 4, 0, 0]} />
                <Bar dataKey="today" name="Can Build Today" fill="var(--ok)" radius={[4, 4, 0, 0]} />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        </div>
      </section>

      {/* BELOW THE FOLD: Reconciled Breakdown (Orders / Products / Days) */}
      <section aria-label="Readiness breakdown table" className="surface-card rounded-2xl p-5 shadow-sm">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap gap-2">
            {(["orders", "products", "days"] as const).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setSubTab(t)}
                className="focus-ring min-h-[44px] rounded-xl px-3.5 py-2 text-sm font-semibold capitalize transition"
                style={
                  subTab === t
                    ? { backgroundColor: "var(--bg-hero)", color: "var(--text-hero)" }
                    : { backgroundColor: "var(--bg-surface-2)", color: "var(--text-ink)" }
                }
              >
                By {t} ({t === "orders" ? data.orders.length : t === "products" ? data.products.length : data.days.length})
              </button>
            ))}
          </div>
          <div className="text-xs font-medium tabular-nums" style={{ color: "var(--text-muted)" }}>
            Totals match month 100%: {fmtUnits(m.expected_units)} / {fmtUnits(m.planned_units)} units
          </div>
        </div>

        {/* Mobile Stacked Cards */}
        <div className="space-y-3 md:hidden">
          {subTab === "orders" &&
            data.orders.map((o) => (
              <button
                key={o.so_id}
                type="button"
                onClick={() => onDrillOrder(o.so_id)}
                className="surface-subtle w-full rounded-xl border p-3.5 text-left space-y-1.5"
                style={{ borderColor: "var(--border-hair)" }}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono font-bold" style={{ color: "var(--accent-text)" }}>
                    {o.so_id} · {o.customer_name}
                  </span>
                  <StatusBadge
                    pct={o.metrics.expected_pct}
                    blocker={o.primary_blocker}
                    planned={o.metrics.planned_units}
                    expected={o.metrics.expected_units}
                  />
                </div>
                <div className="text-sm tabular-nums">
                  Expected: <strong>{fmtUnits(o.metrics.expected_units)}</strong> / {fmtUnits(o.metrics.planned_units)} ·{" "}
                  Risk: <strong>{o.metrics.has_unknown_price && o.metrics.value_at_risk_inr === null ? "Unknown" : fmtInr(o.metrics.value_at_risk_inr)}</strong>
                </div>
                <div className="text-xs tabular-nums" style={{ color: "var(--text-muted)" }}>
                  Safe-to-Promise (&ge;90%): <strong>{o.safe_to_promise_date ?? "Blocked / uncertain"}</strong>
                </div>
                <div className="text-xs" style={{ color: "var(--text-muted)" }}>
                  {o.why_sentence}
                </div>
              </button>
            ))}
          {subTab === "products" &&
            data.products.map((p) => (
              <button
                key={p.fg_code}
                type="button"
                onClick={() => onDrillProduct(p.fg_code)}
                className="surface-subtle w-full rounded-xl border p-3.5 text-left space-y-1.5"
                style={{ borderColor: "var(--border-hair)" }}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono font-bold" style={{ color: "var(--accent-text)" }}>
                    {p.fg_code}
                  </span>
                  <StatusBadge
                    pct={p.metrics.expected_pct}
                    blocker={p.primary_blocker}
                    planned={p.metrics.planned_units}
                    expected={p.metrics.expected_units}
                  />
                </div>
                <div className="text-sm font-medium">{p.fg_name}</div>
                <div className="text-sm tabular-nums">
                  {fmtUnits(p.metrics.expected_units)} / {fmtUnits(p.metrics.planned_units)} · {fmtInr(p.metrics.value_at_risk_inr)} risk
                </div>
              </button>
            ))}
          {subTab === "days" &&
            data.days.map((d) => (
              <button
                key={d.build_date}
                type="button"
                onClick={() => onDrillDay(d.build_date)}
                className="surface-subtle w-full rounded-xl border p-3.5 text-left space-y-1.5"
                style={{ borderColor: "var(--border-hair)" }}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono font-bold" style={{ color: "var(--accent-text)" }}>
                    {d.build_date}
                  </span>
                  <StatusBadge
                    pct={d.metrics.expected_pct}
                    blocker={d.primary_blocker}
                    planned={d.metrics.planned_units}
                    expected={d.metrics.expected_units}
                  />
                </div>
                <div className="text-sm tabular-nums">
                  {fmtUnits(d.metrics.expected_units)} / {fmtUnits(d.metrics.planned_units)} units ({d.is_past ? "Past" : "Forecast"})
                </div>
                <div className="text-xs" style={{ color: "var(--text-muted)" }}>
                  {d.why_sentence}
                </div>
              </button>
            ))}
        </div>

        {/* Desktop Table */}
        <div className="hidden md:block overflow-x-auto">
          {subTab === "orders" && (
            <table className="w-full text-left text-sm">
              <thead className="border-b text-sm uppercase" style={{ borderColor: "var(--border-hair)", color: "var(--text-muted)" }}>
                <tr>
                  <th className="py-2.5 pr-3">Order</th>
                  <th className="py-2.5 pr-3">Customer</th>
                  <th className="py-2.5 pr-3">Due</th>
                  <th className="py-2.5 pr-3 text-right">Planned</th>
                  <th className="py-2.5 pr-3 text-right">Today</th>
                  <th className="py-2.5 pr-3 text-right">Expected</th>
                  <th className="py-2.5 pr-3 text-right">Value at Risk</th>
                  <th className="py-2.5 pr-3">Safe-to-Promise (&ge;90%)</th>
                  <th className="py-2.5 pr-3">Status</th>
                  <th className="py-2.5">Why</th>
                </tr>
              </thead>
              <tbody className="divide-y" style={{ borderColor: "var(--border-hair)" }}>
                {data.orders.map((o) => (
                  <tr
                    key={o.so_id}
                    onClick={() => onDrillOrder(o.so_id)}
                    className="cursor-pointer hover:opacity-90"
                  >
                    <td className="py-3 pr-3 font-mono font-semibold whitespace-nowrap" style={{ color: "var(--accent-text)" }}>
                      {o.so_id}
                    </td>
                    <td className="py-3 pr-3">{o.customer_name}</td>
                    <td className="py-3 pr-3 tabular-nums whitespace-nowrap" style={{ color: "var(--text-muted)" }}>
                      {o.due_date}
                    </td>
                    <td className="py-3 pr-3 text-right tabular-nums whitespace-nowrap">{fmtUnits(o.metrics.planned_units)}</td>
                    <td className="py-3 pr-3 text-right tabular-nums whitespace-nowrap">{fmtUnits(o.metrics.can_build_today_units)}</td>
                    <td className="py-3 pr-3 text-right font-semibold tabular-nums whitespace-nowrap">
                      {fmtUnits(o.metrics.expected_units)}
                    </td>
                    <td className="py-3 pr-3 text-right tabular-nums whitespace-nowrap">
                      {o.metrics.has_unknown_price && o.metrics.value_at_risk_inr === null
                        ? "Unknown"
                        : fmtInr(o.metrics.value_at_risk_inr)}
                    </td>
                    <td className="py-3 pr-3 tabular-nums whitespace-nowrap">
                      {o.safe_to_promise_date ? (
                        <span className="font-mono font-semibold" style={{ color: "var(--ok)" }}>
                          {o.safe_to_promise_date}
                        </span>
                      ) : (
                        <span className="text-sm" style={{ color: "var(--text-muted)" }}>
                          {o.safe_to_promise_note || "Uncertain"}
                        </span>
                      )}
                    </td>
                    <td className="py-3 pr-3">
                      <StatusBadge
                        pct={o.metrics.expected_pct}
                        blocker={o.primary_blocker}
                        planned={o.metrics.planned_units}
                        expected={o.metrics.expected_units}
                      />
                    </td>
                    <td className="py-3 text-sm max-w-md" style={{ color: "var(--text-muted)" }}>
                      {o.why_sentence}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          {subTab === "products" && (
            <table className="w-full text-left text-sm">
              <thead className="border-b text-sm uppercase" style={{ borderColor: "var(--border-hair)", color: "var(--text-muted)" }}>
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
              <tbody className="divide-y" style={{ borderColor: "var(--border-hair)" }}>
                {data.products.map((p) => (
                  <tr key={p.fg_code} onClick={() => onDrillProduct(p.fg_code)} className="cursor-pointer hover:opacity-90">
                    <td className="py-3 pr-3 font-mono font-semibold whitespace-nowrap" style={{ color: "var(--accent-text)" }}>
                      {p.fg_code}
                    </td>
                    <td className="py-3 pr-3">{p.fg_name}</td>
                    <td className="py-3 pr-3 text-sm">{p.bom_approved ? "Approved" : "Pending"}</td>
                    <td className="py-3 pr-3 text-right tabular-nums whitespace-nowrap">{fmtUnits(p.metrics.planned_units)}</td>
                    <td className="py-3 pr-3 text-right font-semibold tabular-nums whitespace-nowrap">{fmtUnits(p.metrics.expected_units)}</td>
                    <td className="py-3 pr-3 text-right tabular-nums whitespace-nowrap">{fmtInr(p.metrics.value_at_risk_inr)}</td>
                    <td className="py-3 pr-3">
                      <StatusBadge
                        pct={p.metrics.expected_pct}
                        blocker={p.primary_blocker}
                        planned={p.metrics.planned_units}
                        expected={p.metrics.expected_units}
                      />
                    </td>
                    <td className="py-3 text-sm max-w-md" style={{ color: "var(--text-muted)" }}>
                      {p.why_sentence}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          {subTab === "days" && (
            <table className="w-full text-left text-sm">
              <thead className="border-b text-sm uppercase" style={{ borderColor: "var(--border-hair)", color: "var(--text-muted)" }}>
                <tr>
                  <th className="py-2.5 pr-3">Build Date</th>
                  <th className="py-2.5 pr-3">Period</th>
                  <th className="py-2.5 pr-3 text-right">Planned</th>
                  <th className="py-2.5 pr-3 text-right">Expected / Built</th>
                  <th className="py-2.5 pr-3 text-right">Likely Range</th>
                  <th className="py-2.5 pr-3">Status</th>
                  <th className="py-2.5">Why</th>
                </tr>
              </thead>
              <tbody className="divide-y" style={{ borderColor: "var(--border-hair)" }}>
                {data.days.map((d) => (
                  <tr key={d.build_date} onClick={() => onDrillDay(d.build_date)} className="cursor-pointer hover:opacity-90">
                    <td className="py-3 pr-3 font-mono font-semibold whitespace-nowrap" style={{ color: "var(--accent-text)" }}>
                      {d.build_date}
                    </td>
                    <td className="py-3 pr-3 text-sm">{d.is_past ? "Past (Actual)" : "Future (Forecast)"}</td>
                    <td className="py-3 pr-3 text-right tabular-nums whitespace-nowrap">{fmtUnits(d.metrics.planned_units)}</td>
                    <td className="py-3 pr-3 text-right font-semibold tabular-nums whitespace-nowrap">{fmtUnits(d.metrics.expected_units)}</td>
                    <td className="py-3 pr-3 text-right text-sm tabular-nums whitespace-nowrap">
                      {fmtUnits(d.metrics.low_units)}–{fmtUnits(d.metrics.high_units)}
                    </td>
                    <td className="py-3 pr-3">
                      <StatusBadge
                        pct={d.metrics.expected_pct}
                        blocker={d.primary_blocker}
                        planned={d.metrics.planned_units}
                        expected={d.metrics.expected_units}
                      />
                    </td>
                    <td className="py-3 text-sm max-w-md" style={{ color: "var(--text-muted)" }}>
                      {d.why_sentence}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </section>

      {/* BELOW THE FOLD: What Changed Since + Allocation Policy Comparison */}
      <section aria-label="Daily changes and allocation policy comparison" className="presenter-hide grid grid-cols-1 gap-5 xl:grid-cols-2">
        {/* What Changed Since */}
        <div className="surface-card rounded-2xl p-5 shadow-sm space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-lg font-semibold">What Changed Since</h3>
              <p className="text-xs" style={{ color: "var(--text-muted)" }}>
                Zero-leakage delta between two as-of dates for {data.month}.
              </p>
            </div>
            <label className="flex items-center gap-1.5 text-xs font-semibold">
              From:
              <input
                type="date"
                aria-label="Compare from as-of date"
                value={diffFromActive}
                max={data.as_of}
                onChange={(e) => setDiffFrom(e.target.value)}
                className="focus-ring surface-subtle rounded-lg px-2 py-1 font-mono text-xs"
              />
              <span>&rarr; {data.as_of}</span>
            </label>
          </div>
          {diffQuery.data?.from_metrics ? (
            <div className="space-y-3 text-sm">
              <div className="grid grid-cols-3 gap-2 text-center">
                <div className="surface-subtle rounded-xl p-2.5">
                  <div className="text-xs" style={{ color: "var(--text-muted)" }}>Readiness</div>
                  <div className="font-bold tabular-nums">
                    {Number(diffQuery.data.score_delta_pts ?? 0) >= 0 ? "+" : ""}
                    {Number(diffQuery.data.score_delta_pts ?? 0).toFixed(2)} pts
                  </div>
                </div>
                <div className="surface-subtle rounded-xl p-2.5">
                  <div className="text-xs" style={{ color: "var(--text-muted)" }}>Expected Units</div>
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
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 text-xs">
                <div className="surface-subtle rounded-xl p-3">
                  <div className="font-bold uppercase mb-1" style={{ color: "var(--ok)" }}>
                    Cleared Blockers ({diffQuery.data.blockers_cleared?.length ?? 0})
                  </div>
                  {(diffQuery.data.blockers_cleared || []).slice(0, 3).map((b: any) => (
                    <div key={b.action_id} className="truncate">{b.title}</div>
                  ))}
                  {(!diffQuery.data.blockers_cleared || diffQuery.data.blockers_cleared.length === 0) && (
                    <div style={{ color: "var(--text-muted)" }}>No blockers cleared in window.</div>
                  )}
                </div>
                <div className="surface-subtle rounded-xl p-3">
                  <div className="font-bold uppercase mb-1" style={{ color: "var(--warn)" }}>
                    New / Slipped ({diffQuery.data.blockers_appeared?.length ?? 0} new · {diffQuery.data.pos_slipped?.length ?? 0} slipped POs)
                  </div>
                  {(diffQuery.data.blockers_appeared || []).slice(0, 2).map((b: any) => (
                    <div key={b.action_id} className="truncate">{b.title}</div>
                  ))}
                  {(diffQuery.data.pos_slipped || []).slice(0, 2).map((p: any) => (
                    <div key={p.po_id} className="truncate">
                      {p.po_id} ({p.vendor_name}, {p.days_overdue}d past promise)
                    </div>
                  ))}
                </div>
              </div>
            </div>
          ) : (
            <div className="text-xs" style={{ color: "var(--text-muted)" }}>Loading daily delta comparison...</div>
          )}
        </div>

        {/* Allocation Policy Comparison */}
        <div className="surface-card rounded-2xl p-5 shadow-sm space-y-3">
          <div>
            <h3 className="text-lg font-semibold">Stock Allocation Policy Comparison</h3>
            <p className="text-xs" style={{ color: "var(--text-muted)" }}>
              {allocQuery.data?.why_policy_matters || "Compares shared-stock allocation by earliest due date vs highest order value."}
            </p>
          </div>
          {allocQuery.data?.earliest_due_date ? (
            <div className="space-y-3 text-sm">
              <div className="grid grid-cols-2 gap-3">
                <div className="surface-subtle rounded-xl p-3">
                  <div className="text-xs font-bold uppercase" style={{ color: "var(--text-muted)" }}>
                    Earliest Due Date First (Baseline)
                  </div>
                  <div className="mt-1 text-xl font-bold tabular-nums">
                    {fmtPct(allocQuery.data.earliest_due_date.expected_pct)}
                  </div>
                  <div className="text-xs tabular-nums" style={{ color: "var(--text-muted)" }}>
                    {fmtUnits(allocQuery.data.earliest_due_date.expected_units)} u · {fmtInr(allocQuery.data.earliest_due_date.value_at_risk_inr)} risk
                  </div>
                </div>
                <div className="surface-subtle rounded-xl p-3">
                  <div className="text-xs font-bold uppercase" style={{ color: "var(--accent-text)" }}>
                    Highest Value First (INR)
                  </div>
                  <div className="mt-1 text-xl font-bold tabular-nums">
                    {fmtPct(allocQuery.data.highest_value_first.expected_pct)}
                  </div>
                  <div className="text-xs tabular-nums" style={{ color: "var(--text-muted)" }}>
                    {fmtUnits(allocQuery.data.highest_value_first.expected_units)} u · {fmtInr(allocQuery.data.highest_value_first.value_at_risk_inr)} risk
                  </div>
                </div>
              </div>
              <div className="text-xs" style={{ color: "var(--text-muted)" }}>
                Switching to Highest Value shifts{" "}
                <strong>{allocQuery.data.delta_units >= 0 ? "+" : ""}{fmtUnits(allocQuery.data.delta_units)} u</strong>{" "}
                ({allocQuery.data.orders_gained} orders gain, {allocQuery.data.orders_lost} lose priority).
                {allocQuery.data.risk_reduced_inr !== null && (
                  <> Net revenue at risk delta: <strong>{fmtInr(-allocQuery.data.risk_reduced_inr)}</strong>.</>
                )}
              </div>
              {allocQuery.data.order_diffs?.length > 0 && (
                <div className="space-y-1 text-xs">
                  {allocQuery.data.order_diffs.slice(0, 3).map((od: any) => (
                    <div key={od.so_id} className="surface-subtle rounded-lg px-2.5 py-1.5 flex justify-between">
                      <span>
                        <strong className="font-mono">{od.so_id}</strong> ({od.customer_name} · due {od.due_date})
                      </span>
                      <span className="font-mono font-semibold tabular-nums">
                        {od.delta_units >= 0 ? "+" : ""}{fmtUnits(od.delta_units)} u
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ) : (
            <div className="text-xs" style={{ color: "var(--text-muted)" }}>Comparing allocation policies...</div>
          )}
        </div>
      </section>
    </div>
  );
}
