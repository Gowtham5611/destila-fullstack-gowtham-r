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

function friendlyModelLabel(modelName: string): { title: string; subtitle: string } {
  if (modelName.startsWith("v0")) {
    return {
      title: "Simple Stock + Approved PO Count",
      subtitle: "Assumes approved POs deliver 100% on their promised date",
    };
  }
  if (modelName.startsWith("v1")) {
    return {
      title: "Supplier Delay Risk Model",
      subtitle: "Weights open POs by supplier history, PO age, and quality pass rate",
    };
  }
  return {
    title: "Prior-Month Adjusted Risk Model",
    subtitle: "Supplier risk model adjusted using only prior completed months",
  };
}

function BacktestPanel({ title, bt, verdict }: { title: string; bt: any; verdict: string }) {
  const models: any[] = bt?.models || [];
  const adjModel = models[2];

  return (
    <div className="surface-card rounded-2xl p-5 shadow-sm space-y-4">
      <div>
        <span className="text-xs font-bold uppercase tracking-wider" style={{ color: "var(--accent-text)" }}>
          As of {bt.as_of} · Evaluated through {bt.eval_end_date}
        </span>
        <h2 className="text-lg font-semibold mt-0.5">{title}</h2>
      </div>

      <div className="text-xs font-bold uppercase tracking-wider" style={{ color: "var(--text-muted)" }}>
        Does our score beat a simple stock &amp; PO count?
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="border-b text-sm uppercase" style={{ borderColor: "var(--border-hair)", color: "var(--text-muted)" }}>
            <tr>
              <th className="py-2 pr-2">Forecast Method</th>
              <th className="py-2 pr-2 text-right">Predicted</th>
              <th className="py-2 pr-2 text-right">Actually Built</th>
              <th className="py-2 pr-2 text-right">Over / Under</th>
              <th className="py-2 pr-2 text-right">Line Avg Error</th>
              <th className="py-2 pr-2 text-right">Day Avg Error</th>
              <th className="py-2 text-right">Product Avg Error</th>
            </tr>
          </thead>
          <tbody className="divide-y" style={{ borderColor: "var(--border-hair)" }}>
            {models.map((m) => {
              const lbl = friendlyModelLabel(m.model_name);
              return (
                <tr key={m.model_name}>
                  <td className="py-2.5 pr-2">
                    <div className="font-semibold text-sm">{lbl.title}</div>
                    <div className="text-sm" style={{ color: "var(--text-muted)" }}>{lbl.subtitle}</div>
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
              );
            })}
          </tbody>
        </table>
      </div>
      <div className="surface-subtle rounded-xl border p-3 text-sm" style={{ borderColor: "var(--border-hair)" }}>
        <strong>Verdict:</strong> {verdict}
      </div>

      {/* Top Order Misses */}
      <div>
        <div className="text-xs font-bold uppercase mb-2" style={{ color: "var(--text-muted)" }}>
          Largest Order Differences (Prior-Month Adjusted Model)
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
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
              {(adjModel?.top_misses || []).slice(0, 5).map((m: any) => (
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
    nov_v1_n: b.count ?? 0,
    nov_v2: nov?.models?.[2]?.reliability_buckets?.[i]?.mean_actual_pct,
    nov_v2_n: nov?.models?.[2]?.reliability_buckets?.[i]?.count ?? 0,
    dec_v1_n: dec?.models?.[1]?.reliability_buckets?.[i]?.count ?? 0,
    dec_v2: dec?.models?.[2]?.reliability_buckets?.[i]?.mean_actual_pct,
    dec_v2_n: dec?.models?.[2]?.reliability_buckets?.[i]?.count ?? 0,
  }));

  return (
    <div className="space-y-6">
      {/* Header & Honest Disclosure of In-Sample vs Out-of-Sample Changes */}
      <div className="surface-card rounded-2xl p-5 shadow-sm space-y-4">
        <div>
          <h1 className="text-xl font-semibold">Historical Accuracy Test (Nov 1 &amp; Dec 1)</h1>
          <p className="text-sm" style={{ color: "var(--text-muted)" }}>
            Time-travel test using only orders, approvals, receipts, quality checks, and stock snapshots recorded before the test date. Prior-month adjustments use only completed earlier months — never the month being tested.
          </p>
        </div>

        <div
          className="rounded-xl border p-4 space-y-2.5 text-sm"
          style={{ backgroundColor: "var(--accent-soft)", borderColor: "var(--accent)", color: "var(--accent-soft-ink)" }}
        >
          <div className="text-xs font-bold uppercase tracking-wider">
            Honest Audit: What Was Built Before vs. After Seeing November Results
          </div>
          <p className="text-sm">
            <strong>Important honesty note:</strong> The November 1 Supplier Delay Risk score is <strong>not a pure blind test</strong> because two missing-stock rules were added after seeing our first November misses. Only the <strong>Prior-Month Adjusted score fitted on October</strong> and the <strong>December 1 test</strong> had zero peek at the month being scored.
          </p>
          <details className="pt-1 text-sm">
            <summary className="cursor-pointer font-semibold">How is this calculated? (technical model labels v0/v1/v2 &amp; audit log)</summary>
            <ul className="mt-2 list-disc pl-5 space-y-1">
              <li>
                <span className="font-mono text-xs px-1.5 py-0.5 rounded bg-black/10 dark:bg-white/10 mr-1.5">[derived from data before the cutoff]</span>
                Empirical Bayes supplier/lane delay distributions, PO-age survival hazard, Beta quality pass rates, 6-day Monday snapshot roll-forward, and v2 hyperparameters (MAE / bias fitted solely on Oct for Nov; Oct+Nov for Dec).
              </li>
              <li>
                <span className="font-mono text-xs px-1.5 py-0.5 rounded bg-black/10 dark:bg-white/10 mr-1.5">[made after seeing the test month]</span>
                Audited GRN/QC-ledger stock fallback for 3 RMs missing from <code>inventory_snapshots.csv</code> (<code>RM-BKP-60</code>, <code>RM-ICH-0001</code>, <code>RM-MTB-75</code>) and weekly Kanban bin logic for 10 zero-PO consumables — added after an initial Nov 1 run hit 1.56%, lifting v1 to 41.5%.
              </li>
              <li>
                <strong>How &ldquo;Actual Built&rdquo; (`11,770` Nov units) is computed:</strong> Raw <code>production_actuals.csv</code> sums to <strong>14,670</strong> units in November; actuals are matched FIFO by <code>build_date</code> to matching <code>(so_id, fg_code)</code> November plan lines capped at each line&apos;s <code>planned_qty</code> (`11,770` units = 54.0%), while `2,900` earlier-order catch-up units are tracked separately.
              </li>
            </ul>
          </details>
        </div>
      </div>

      {/* Side-by-Side Nov 1 and Dec 1 Comparison */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
        <BacktestPanel
          title="Test 1: November Final Plan (Nov 1 → Nov 30)"
          bt={nov}
          verdict="The Simple Stock + PO Count is closest on the November monthly total (+1.1 pts) only because large line errors cancel out; Supplier Delay has lower line/product error (33.4 / 22.0 vs 41.7 / 33.6), while Prior-Month Adjusted gives the best daily error (18.8 pts)."
        />
        <BacktestPanel
          title="Test 2: December First Half (Dec 1 → Dec 14)"
          bt={dec}
          verdict="Both risk models clearly beat the simple count (+25.3 pts over-prediction) on every metric; Supplier Delay has lower line/product error (16.2 / 15.0 vs 18.6 / 15.2), while Prior-Month Adjusted brings monthly over/under error down to +0.7 pts."
        />
      </div>

      {/* Reliability Curve */}
      <div className="surface-card rounded-2xl p-5 shadow-sm space-y-4">
        <div>
          <h3 className="text-lg font-semibold">Prediction Confidence Chart (Predicted Score vs. Actually Built %)</h3>
          <p className="text-sm" style={{ color: "var(--text-muted)" }}>
            Points near the dashed diagonal mean our predicted readiness percentage matched how much was really built. Line counts (<code>n</code>) in each group appear below.
          </p>
        </div>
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
                <Line type="monotone" dataKey="ideal" name="Ideal Match" stroke="var(--text-muted)" strokeDasharray="5 5" />
                <Line type="monotone" dataKey="nov_v0" name="Simple Count (Nov)" stroke="#888888" strokeWidth={2} />
                <Line type="monotone" dataKey="nov_v1" name="Delay Model (Nov)" stroke="var(--ok)" strokeWidth={2.5} />
                <Line type="monotone" dataKey="nov_v2" name="Adjusted Model (Nov)" stroke="var(--accent)" strokeWidth={3} />
                <Line type="monotone" dataKey="dec_v2" name="Adjusted Model (Dec)" stroke="#3B82F6" strokeWidth={2.5} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Bucket Line Counts + 60-80% Explanation */}
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b text-sm uppercase" style={{ borderColor: "var(--border-hair)", color: "var(--text-muted)" }}>
              <tr>
                <th className="py-2 pr-3">Score Group</th>
                <th className="py-2 pr-3 text-right">Delay Model Nov (n)</th>
                <th className="py-2 pr-3 text-right">Delay Model Actual</th>
                <th className="py-2 pr-3 text-right">Adjusted Nov (n)</th>
                <th className="py-2 pr-3 text-right">Adjusted Actual</th>
                <th className="py-2 pr-3 text-right">Adjusted Dec (n)</th>
                <th className="py-2 text-right">Dec Actual</th>
              </tr>
            </thead>
            <tbody className="divide-y" style={{ borderColor: "var(--border-hair)" }}>
              {relData.map((r: any) => (
                <tr key={r.bucket}>
                  <td className="py-2 pr-3 font-mono font-semibold">{r.bucket}</td>
                  <td className="py-2 pr-3 text-right tabular-nums">{r.nov_v1_n}</td>
                  <td className="py-2 pr-3 text-right tabular-nums">{r.nov_v1 !== null ? `${r.nov_v1}%` : "—"}</td>
                  <td className="py-2 pr-3 text-right tabular-nums">{r.nov_v2_n}</td>
                  <td className="py-2 pr-3 text-right tabular-nums">{r.nov_v2 !== null ? `${r.nov_v2}%` : "—"}</td>
                  <td className="py-2 pr-3 text-right tabular-nums">{r.dec_v2_n}</td>
                  <td className="py-2 text-right tabular-nums">{r.dec_v2 !== null ? `${r.dec_v2}%` : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="text-sm" style={{ color: "var(--text-muted)" }}>
          <strong>Why the November 60–80% bucket dipped (24.4% uncalibrated, 31.1% October-calibrated):</strong> It contains <code>n=17</code> (Risk model) to <code>n=31</code> (Oct-calibrated) lines dominated by orders like <code>SO-143</code> (pred 67.5%, actual 0%) and <code>SO-145</code> (pred 71.8%, actual 7.0%), where materials arrived on time enough for ~70% readiness but assembly-line sequencing/capacity held them on the floor. In December (<code>n=6</code>), the 60–80% bucket achieved <strong>70.0% actual vs 68.4% predicted</strong>.
        </p>
      </div>
    </div>
  );
}
