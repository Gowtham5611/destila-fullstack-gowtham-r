import { useQuery } from "@tanstack/react-query";
import {
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { api } from "../api/client";
import { fmtUnits } from "../utils/format";
import { ErrorRetryCard, SkeletonCards, SkeletonTable } from "./QueryState";

function BacktestPanel({ title, bt }: { title: string; bt: any }) {
  const models: any[] = bt?.models || [];
  const v2 = models[2];

  return (
    <div className="surface-card rounded-2xl p-5 shadow-sm space-y-4">
      <div>
        <span className="text-xs font-bold uppercase tracking-wider" style={{ color: "var(--accent-text)" }}>
          As of {bt.as_of} · Evaluated through {bt.eval_end_date}
        </span>
        <h2 className="text-lg font-semibold mt-0.5">{title}</h2>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="border-b text-xs uppercase" style={{ borderColor: "var(--border-hair)", color: "var(--text-muted)" }}>
            <tr>
              <th className="py-2 pr-2">Model</th>
              <th className="py-2 pr-2 text-right">Pred</th>
              <th className="py-2 pr-2 text-right">Actual</th>
              <th className="py-2 pr-2 text-right">Bias</th>
              <th className="py-2 pr-2 text-right">Line MAE</th>
              <th className="py-2 pr-2 text-right">Day MAE</th>
              <th className="py-2 text-right">Prod MAE</th>
            </tr>
          </thead>
          <tbody className="divide-y" style={{ borderColor: "var(--border-hair)" }}>
            {models.map((m) => (
              <tr key={m.model_name}>
                <td className="py-2.5 pr-2">
                  <div className="font-semibold text-sm">{m.model_name}</div>
                  <div className="text-xs" style={{ color: "var(--text-muted)" }}>{m.description}</div>
                </td>
                <td className="py-2.5 pr-2 text-right font-semibold tabular-nums whitespace-nowrap">
                  {m.predicted_pct.toFixed(1)}% ({fmtUnits(m.predicted_units)})
                </td>
                <td className="py-2.5 pr-2 text-right tabular-nums whitespace-nowrap">
                  {m.actual_pct.toFixed(1)}% ({fmtUnits(m.actual_units)})
                </td>
                <td className="py-2.5 pr-2 text-right tabular-nums whitespace-nowrap">
                  {m.month_bias_pts >= 0 ? "+" : ""}
                  {m.month_bias_pts.toFixed(1)} pts
                </td>
                <td className="py-2.5 pr-2 text-right tabular-nums">{m.line_mae_pts.toFixed(1)}</td>
                <td className="py-2.5 pr-2 text-right tabular-nums">{m.day_mae_pts.toFixed(1)}</td>
                <td className="py-2.5 text-right tabular-nums">{m.product_mae_pts.toFixed(1)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Top Order Misses */}
      <div>
        <div className="text-xs font-bold uppercase mb-2" style={{ color: "var(--text-muted)" }}>
          Largest Order Misses (v2 Calibrated)
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b uppercase" style={{ borderColor: "var(--border-hair)", color: "var(--text-muted)" }}>
              <tr>
                <th className="py-1.5 pr-2">Order</th>
                <th className="py-1.5 pr-2">Customer</th>
                <th className="py-1.5 pr-2 text-right">Planned</th>
                <th className="py-1.5 pr-2 text-right">Pred</th>
                <th className="py-1.5 text-right">Actual</th>
              </tr>
            </thead>
            <tbody className="divide-y" style={{ borderColor: "var(--border-hair)" }}>
              {(v2?.top_misses || []).slice(0, 5).map((m: any) => (
                <tr key={m.so_id}>
                  <td className="py-1.5 pr-2 font-mono font-semibold" style={{ color: "var(--accent-text)" }}>{m.so_id}</td>
                  <td className="py-1.5 pr-2">{m.customer_name}</td>
                  <td className="py-1.5 pr-2 text-right tabular-nums">{fmtUnits(m.planned_units)}</td>
                  <td className="py-1.5 pr-2 text-right tabular-nums">{m.predicted_pct}%</td>
                  <td className="py-1.5 text-right font-semibold tabular-nums">{m.actual_pct}%</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

export function BacktestView({ asOf }: { asOf: string }) {
  const query = useQuery({
    queryKey: ["backtest", asOf],
    queryFn: () => api.getBacktest(asOf),
  });

  if (query.isLoading) {
    return (
      <div className="space-y-4">
        <SkeletonCards count={2} />
        <SkeletonTable rows={5} />
      </div>
    );
  }
  if (query.isError) return <ErrorRetryCard error={query.error} onRetry={() => void query.refetch()} />;
  if (!query.data) return null;

  const nov = query.data.november;
  const dec = query.data.december_partial;

  const relData = (nov?.models?.[1]?.reliability_buckets || []).map((b: any, i: number) => ({
    bucket: b.bucket,
    ideal: [10, 30, 50, 70, 90][i],
    nov_v0: nov?.models?.[0]?.reliability_buckets?.[i]?.mean_actual_pct,
    nov_v1: b.mean_actual_pct,
    nov_v2: nov?.models?.[2]?.reliability_buckets?.[i]?.mean_actual_pct,
    dec_v2: dec?.models?.[2]?.reliability_buckets?.[i]?.mean_actual_pct,
  }));

  return (
    <div className="space-y-6">
      {/* Header & Plain-English "What went wrong and what we changed" */}
      <div className="surface-card rounded-2xl p-5 shadow-sm space-y-4">
        <div>
          <h1 className="text-xl font-semibold">Back-Test &amp; Out-of-Sample Calibration</h1>
          <p className="text-sm" style={{ color: "var(--text-muted)" }}>
            Strict zero-leakage test: only orders, approvals, receipts, quality checks, and stock dated strictly before the test date are visible. Calibration (v2) is fitted ONLY on prior completed month(s) — never on the test month.
          </p>
        </div>

        <div
          className="rounded-xl border p-4 space-y-2 text-sm"
          style={{ backgroundColor: "var(--accent-soft)", borderColor: "var(--accent)", color: "var(--accent-soft-ink)" }}
        >
          <div className="text-xs font-bold uppercase tracking-wider">
            What went wrong in early back-tests — and what we changed
          </div>
          <ul className="list-disc pl-5 space-y-1">
            <li>
              <strong>Initial v1 under-predicted November at 1.56% (actual 54.0%):</strong> Three active parts (<code>RM-BKP-60</code>, <code>RM-ICH-0001</code>, <code>RM-MTB-75</code>) were completely missing from all warehouse snapshots despite 25,121 quality-passed units received, and 10 zero-PO consumables (like screws) drained out on Day 3. Adding an audited GRN/quality ledger fallback and weekly Kanban replenishment raised v1 to <strong>41.5%</strong> (cutting Line MAE from 41.7 to 33.4 pts).
            </li>
            <li>
              <strong>Out-of-sample calibration (v2, fitted on October only):</strong> Raised November prediction from 41.5% to <strong>47.6%</strong> (bias narrowed from -12.5 to -6.4 pts; Day MAE 18.8 pts) and hit <strong>33.3% vs 32.6% actual (+0.7 pts bias)</strong> on Dec 1–14.
            </li>
            <li>
              <strong>Why v1/v2 still under-predicts ~6 pts in Nov:</strong> 84 deliveries were sitting at the factory gate before Nov 1 awaiting GRN booking, and line-sequencing priorities held a few material-ready orders (like <code>SO-143</code>) on the floor.
            </li>
          </ul>
        </div>
      </div>

      {/* Side-by-Side Nov 1 and Dec 1 Comparison */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
        <BacktestPanel title="Test 1: November Final Plan (Nov 1 → Nov 30)" bt={nov} />
        <BacktestPanel title="Test 2: December First Half (Dec 1 → Dec 14)" bt={dec} />
      </div>

      {/* Reliability Curve */}
      <div className="surface-card rounded-2xl p-5 shadow-sm">
        <h3 className="text-lg font-semibold">Calibration Reliability Curve (Predicted Bucket vs Actual Built %)</h3>
        <p className="text-sm mb-3" style={{ color: "var(--text-muted)" }}>
          Points near the dashed diagonal mean predicted readiness probabilities match real factory build rates.
        </p>
        <div className="overflow-x-auto">
          <div className="h-72 min-w-[520px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={relData} margin={{ top: 10, right: 20, left: 4, bottom: 8 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--chart-grid)" />
                <XAxis dataKey="bucket" tick={{ fontSize: 12, fill: "var(--text-muted)" }} />
                <YAxis
                  domain={[0, 100]}
                  unit="%"
                  tick={{ fontSize: 12, fill: "var(--text-muted)" }}
                  label={{ value: "Actual Built %", angle: -90, position: "insideLeft", fill: "var(--text-muted)", fontSize: 12 }}
                />
                <Tooltip
                  contentStyle={{
                    backgroundColor: "var(--bg-surface)",
                    borderColor: "var(--border-hair)",
                    color: "var(--text-ink)",
                    borderRadius: "10px",
                  }}
                />
                <Legend wrapperStyle={{ fontSize: "13px" }} />
                <Line type="monotone" dataKey="ideal" name="Ideal Diagonal" stroke="var(--text-muted)" strokeDasharray="5 5" />
                <Line type="monotone" dataKey="nov_v0" name="Nov v0 Baseline" stroke="#888888" strokeWidth={2} />
                <Line type="monotone" dataKey="nov_v1" name="Nov v1 Empirical" stroke="var(--ok)" strokeWidth={2.5} />
                <Line type="monotone" dataKey="nov_v2" name="Nov v2 (Oct-calibrated)" stroke="var(--accent)" strokeWidth={3} />
                <Line type="monotone" dataKey="dec_v2" name="Dec v2 (Oct+Nov-cal)" stroke="#3B82F6" strokeWidth={2.5} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>
    </div>
  );
}
