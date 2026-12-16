import { useEffect, useState } from "react";
import {
  CartesianGrid,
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
import { fmtUnits } from "../utils/format";

export function BacktestView({ asOf }: { asOf: string }) {
  const [data, setData] = useState<any>(null);
  const [period, setPeriod] = useState<"november" | "december_partial">("november");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setLoading(true);
    api
      .getBacktest(asOf)
      .then(setData)
      .finally(() => setLoading(false));
  }, [asOf]);

  if (loading) {
    return (
      <div className="rounded-xl border border-black/10 bg-white p-8 text-center text-sm text-neutral-500">
        Running out-of-sample back-tests (Nov 1 and Dec 1)...
      </div>
    );
  }
  if (!data) return null;

  const bt = data[period];
  const models: any[] = bt.models || [];
  const v1 = models[1];
  const v2 = models[2];

  // Build reliability chart series
  const relData = (v1?.reliability_buckets || []).map((b: any, i: number) => ({
    bucket: b.bucket,
    v0_actual: models[0]?.reliability_buckets?.[i]?.mean_actual_pct,
    v1_actual: b.mean_actual_pct,
    v2_actual: v2?.reliability_buckets?.[i]?.mean_actual_pct,
    ideal: [10, 30, 50, 70, 90][i],
  }));

  return (
    <div className="space-y-6">
      <div className="rounded-2xl border border-black/10 bg-white p-5 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-xl font-semibold">Back-Test & Out-of-Sample Calibration</h2>
            <p className="text-sm text-neutral-600">
              Strict zero-leakage test: only data dated strictly before <strong>{bt.as_of}</strong> is visible. Calibration v2 is fitted ONLY on prior completed month(s).
            </p>
          </div>
          <div className="flex gap-2">
            <button
              onClick={() => setPeriod("november")}
              className={`rounded-lg px-3.5 py-2 text-xs font-semibold ${
                period === "november" ? "bg-[#1A1A1A] text-white" : "bg-[#F0F0F0] text-neutral-700"
              }`}
            >
              Nov 1 → Nov 30 (Full Month)
            </button>
            <button
              onClick={() => setPeriod("december_partial")}
              className={`rounded-lg px-3.5 py-2 text-xs font-semibold ${
                period === "december_partial" ? "bg-[#1A1A1A] text-white" : "bg-[#F0F0F0] text-neutral-700"
              }`}
            >
              Dec 1 → Dec 14 (First Half)
            </button>
          </div>
        </div>

        {/* Model Comparison Table */}
        <div className="mt-5 overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-black/10 text-xs uppercase text-neutral-500">
              <tr>
                <th className="py-2.5 pr-3">Model Version</th>
                <th className="py-2.5 pr-3 text-right">Predicted</th>
                <th className="py-2.5 pr-3 text-right">Actual Built</th>
                <th className="py-2.5 pr-3 text-right">Month Bias</th>
                <th className="py-2.5 pr-3 text-right">Line MAE</th>
                <th className="py-2.5 pr-3 text-right">Order Wt MAE</th>
                <th className="py-2.5 text-right">Day MAE</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-black/5">
              {models.map((m) => (
                <tr key={m.model_name}>
                  <td className="py-3 pr-3">
                    <div className="font-semibold">{m.model_name}</div>
                    <div className="text-xs text-neutral-600">{m.description}</div>
                  </td>
                  <td className="py-3 pr-3 text-right font-semibold tabular-nums">
                    {m.predicted_pct.toFixed(1)}% ({fmtUnits(m.predicted_units)})
                  </td>
                  <td className="py-3 pr-3 text-right tabular-nums">
                    {m.actual_pct.toFixed(1)}% ({fmtUnits(m.actual_units)})
                  </td>
                  <td className="py-3 pr-3 text-right tabular-nums font-semibold">
                    {m.month_bias_pts >= 0 ? "+" : ""}
                    {m.month_bias_pts.toFixed(2)} pts
                  </td>
                  <td className="py-3 pr-3 text-right tabular-nums">{m.line_mae_pts.toFixed(2)} pts</td>
                  <td className="py-3 pr-3 text-right tabular-nums font-semibold text-[#C45C26]">
                    {m.order_weighted_mae_pts.toFixed(2)} pts
                  </td>
                  <td className="py-3 text-right tabular-nums">{m.day_mae_pts.toFixed(2)} pts</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Reliability Chart + Top Misses */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div className="rounded-2xl border border-black/10 bg-white p-5 shadow-sm">
          <h3 className="text-lg font-semibold">Reliability Curve (Predicted Bucket vs Actual Achieved)</h3>
          <p className="text-xs text-neutral-500 mb-3">
            Closer to the dashed diagonal means better probability calibration across low, medium, and high confidence lines.
          </p>
          <div className="h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={relData}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E7E5E4" />
                <XAxis dataKey="bucket" tick={{ fontSize: 12 }} />
                <YAxis domain={[0, 100]} tick={{ fontSize: 12 }} unit="%" />
                <Tooltip />
                <Legend />
                <ReferenceLine stroke="#999" strokeDasharray="4 4" />
                <Line type="monotone" dataKey="ideal" name="Ideal Diagonal" stroke="#9A9A9A" strokeDasharray="5 5" />
                <Line type="monotone" dataKey="v0_actual" name="v0 Baseline" stroke="#6B6B6B" strokeWidth={2} />
                <Line type="monotone" dataKey="v1_actual" name="v1 Empirical" stroke="#3D7A3D" strokeWidth={2.5} />
                <Line type="monotone" dataKey="v2_actual" name="v2 Calibrated" stroke="#C45C26" strokeWidth={3} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="rounded-2xl border border-black/10 bg-white p-5 shadow-sm">
          <h3 className="text-lg font-semibold">Largest Order-Level Misses (v2)</h3>
          <p className="text-xs text-neutral-500 mb-3">
            Where predicted vs actual diverged most (unplanned rush builds, late PO clearances, or shop-floor deferrals).
          </p>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-black/10 text-xs uppercase text-neutral-500">
                <tr>
                  <th className="py-2 pr-3">Order</th>
                  <th className="py-2 pr-3">Customer</th>
                  <th className="py-2 pr-3 text-right">Planned</th>
                  <th className="py-2 pr-3 text-right">Pred</th>
                  <th className="py-2 text-right">Actual</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-black/5">
                {(v2?.top_misses || []).map((m: any) => (
                  <tr key={m.so_id}>
                    <td className="py-2 pr-3 font-mono font-semibold text-[#C45C26]">{m.so_id}</td>
                    <td className="py-2 pr-3 text-xs">{m.customer_name}</td>
                    <td className="py-2 pr-3 text-right tabular-nums">{fmtUnits(m.planned_units)}</td>
                    <td className="py-2 pr-3 text-right tabular-nums">
                      {fmtUnits(m.predicted_units)} ({m.predicted_pct}%)
                    </td>
                    <td className="py-2 text-right tabular-nums font-semibold">
                      {fmtUnits(m.actual_units)} ({m.actual_pct}%)
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}
