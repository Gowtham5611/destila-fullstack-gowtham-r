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

function BacktestPanel({ title, bt, verdict }: { title: string; bt: any; verdict: string }) {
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

      <div className="text-xs font-bold uppercase tracking-wider" style={{ color: "var(--text-muted)" }}>
        Does the model beat the naive baseline?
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
      <div className="surface-subtle rounded-xl border p-3 text-sm" style={{ borderColor: "var(--border-hair)" }}>
        <strong>Verdict:</strong> {verdict}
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
          <h1 className="text-xl font-semibold">Back-Test &amp; Out-of-Sample Calibration</h1>
          <p className="text-sm" style={{ color: "var(--text-muted)" }}>
            Strict zero-leakage test: only orders, approvals, receipts, quality checks, and stock dated strictly before the test date are visible. Calibration (v2) is fitted ONLY on prior completed month(s) — never on the test month.
          </p>
        </div>

        <div
          className="rounded-xl border p-4 space-y-2.5 text-sm"
          style={{ backgroundColor: "var(--accent-soft)", borderColor: "var(--accent)", color: "var(--accent-soft-ink)" }}
        >
          <div className="text-xs font-bold uppercase tracking-wider">
            Honest Model Change Audit: Pre-Cutoff vs. Post-Test-Month Adjustments
          </div>
          <p className="text-sm">
            <strong>Important honesty note:</strong> The November 1 result for <strong>v1 is NOT fully out-of-sample</strong> — two structural fixes below were discovered only after inspecting November 1 misses. Only <strong>v2 hyperparameters fitted on October (`as_of=2026-10-05`)</strong> and the <strong>December 1 evaluation</strong> are true out-of-sample tests.
          </p>
          <ul className="list-disc pl-5 space-y-1">
            <li>
              <span className="font-mono text-xs px-1.5 py-0.5 rounded bg-black/10 dark:bg-white/10 mr-1.5">[derived from data before the cutoff]</span>
              Vendor/lane Empirical Bayes delay CDFs, PO-age overdue survival, Beta quality pass rates, 6-day Monday snapshot roll-forward, and <code>v2</code> hyperparameter calibration (fitted solely on October for Nov; Oct+Nov for Dec).
            </li>
            <li>
              <span className="font-mono text-xs px-1.5 py-0.5 rounded bg-black/10 dark:bg-white/10 mr-1.5">[made after seeing the test month]</span>
              Audited GRN/QC-ledger stock fallback for 3 RMs missing from <code>inventory_snapshots.csv</code> (<code>RM-BKP-60</code>, <code>RM-ICH-0001</code>, <code>RM-MTB-75</code>) and weekly Kanban bin logic for 10 zero-PO consumables — added after an initial Nov 1 run hit 1.56%, lifting v1 to 41.5%.
            </li>
            <li>
              <strong>How &ldquo;Actual Built&rdquo; (`11,770` Nov units) is computed:</strong> Raw <code>production_actuals.csv</code> sums to <strong>14,670</strong> units in November; we allocate actuals FIFO by <code>build_date</code> to matching <code>(so_id, fg_code)</code> November plan lines capped at each line&apos;s <code>planned_qty</code> (`11,770` units = 54.0%), while `2,900` earlier-order catch-up units are tracked separately.
            </li>
          </ul>
        </div>
      </div>

      {/* Side-by-Side Nov 1 and Dec 1 Comparison */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
        <BacktestPanel
          title="Test 1: November Final Plan (Nov 1 → Nov 30)"
          bt={nov}
          verdict="v0 has the lowest November headline bias (+1.1 pts via cancelling line errors), while v1 has the best Line MAE (33.4 vs 41.7) and Product MAE (22.0 vs 33.6), and Oct-calibrated v2 has the best Day MAE (18.8) with higher Line MAE (35.0) than v1."
        />
        <BacktestPanel
          title="Test 2: December First Half (Dec 1 → Dec 14)"
          bt={dec}
          verdict="Both v1 and v2 decisively beat naive v0 (+25.3 pts bias) across every error metric; v1 has lower Line MAE (16.2) and Product MAE (15.0) than v2 (18.6 / 15.2), while v2 brings month bias down to +0.7 pts."
        />
      </div>

      {/* Reliability Curve */}
      <div className="surface-card rounded-2xl p-5 shadow-sm space-y-4">
        <div>
          <h3 className="text-lg font-semibold">Calibration Reliability Curve (Predicted Bucket vs Actual Built %)</h3>
          <p className="text-sm" style={{ color: "var(--text-muted)" }}>
            Points near the dashed diagonal mean predicted readiness probabilities match real factory build rates. Bucket sample sizes (<code>n</code>) appear below.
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
                <Line type="monotone" dataKey="ideal" name="Ideal Diagonal" stroke="var(--text-muted)" strokeDasharray="5 5" />
                <Line type="monotone" dataKey="nov_v0" name="Nov v0 Baseline" stroke="#888888" strokeWidth={2} />
                <Line type="monotone" dataKey="nov_v1" name="Nov v1 Empirical" stroke="var(--ok)" strokeWidth={2.5} />
                <Line type="monotone" dataKey="nov_v2" name="Nov v2 (Oct-calibrated)" stroke="var(--accent)" strokeWidth={3} />
                <Line type="monotone" dataKey="dec_v2" name="Dec v2 (Oct+Nov-cal)" stroke="#3B82F6" strokeWidth={2.5} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Bucket Line Counts + 60-80% Explanation */}
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b text-xs uppercase" style={{ borderColor: "var(--border-hair)", color: "var(--text-muted)" }}>
              <tr>
                <th className="py-2 pr-3">Bucket</th>
                <th className="py-2 pr-3 text-right">Nov v1 (n)</th>
                <th className="py-2 pr-3 text-right">Nov v1 Actual</th>
                <th className="py-2 pr-3 text-right">Nov v2 (n)</th>
                <th className="py-2 pr-3 text-right">Nov v2 Actual</th>
                <th className="py-2 pr-3 text-right">Dec v2 (n)</th>
                <th className="py-2 text-right">Dec v2 Actual</th>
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
          <strong>Why the November 60–80% bucket dipped (24.4% in v1, 31.1% in v2):</strong> It contains <code>n=17</code> (v1) to <code>n=31</code> (v2) lines dominated by orders like <code>SO-143</code> (pred 67.5%, actual 0%) and <code>SO-145</code> (pred 71.8%, actual 7.0%), where materials arrived on time enough for ~70% readiness but assembly-line sequencing/capacity held them on the floor. In December (<code>n=6</code>), the 60–80% bucket achieved <strong>70.0% actual vs 68.4% predicted</strong>.
        </p>
      </div>
    </div>
  );
}
