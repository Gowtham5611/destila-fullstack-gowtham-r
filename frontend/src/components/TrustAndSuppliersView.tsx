import { useEffect, useState } from "react";
import { api } from "../api/client";
import { fmtUnits } from "../utils/format";

export function TrustAndSuppliersView({
  asOf,
  month,
  initialSub,
}: {
  asOf: string;
  month: string;
  initialSub: "trust" | "suppliers";
}) {
  const [sub, setSub] = useState<"trust" | "suppliers">(initialSub);
  const [dq, setDq] = useState<any>(null);
  const [sups, setSups] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setSub(initialSub);
  }, [initialSub]);

  useEffect(() => {
    setLoading(true);
    Promise.all([api.getDataQuality(asOf, month), api.getSuppliers(asOf)])
      .then(([dqRes, supRes]) => {
        setDq(dqRes);
        setSups(supRes.suppliers || []);
      })
      .finally(() => setLoading(false));
  }, [asOf, month]);

  if (loading) {
    return (
      <div className="rounded-xl border border-black/10 bg-white p-8 text-center text-sm text-neutral-500">
        Loading Data Trust audit and supplier history as of {asOf}...
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="flex gap-2">
        <button
          onClick={() => setSub("trust")}
          className={`rounded-lg px-4 py-2 text-sm font-semibold ${
            sub === "trust" ? "bg-[#1A1A1A] text-white" : "bg-white border border-black/10 text-neutral-700"
          }`}
        >
          Data Trust Center ({dq?.issues?.length ?? 0} checks)
        </button>
        <button
          onClick={() => setSub("suppliers")}
          className={`rounded-lg px-4 py-2 text-sm font-semibold ${
            sub === "suppliers" ? "bg-[#1A1A1A] text-white" : "bg-white border border-black/10 text-neutral-700"
          }`}
        >
          Supplier Delivery & Quality ({sups.length} vendors)
        </button>
      </div>

      {sub === "trust" && dq && (
        <div className="space-y-4">
          <div className="rounded-2xl border border-black/10 bg-white p-5 shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-xl font-semibold">Data Trust Center</h2>
                <p className="text-sm text-neutral-600">{dq.confidence.summary}</p>
              </div>
              <div className="rounded-xl bg-[#1A1A1A] px-4 py-2 text-white text-right">
                <div className="text-xs text-neutral-400">Headline Confidence</div>
                <div className="text-lg font-bold">
                  {dq.confidence.level} ({dq.confidence.score_pct}%)
                </div>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4">
            {dq.issues.map((iss: any) => (
              <div key={iss.code} className="rounded-2xl border border-black/10 bg-white p-5 shadow-sm">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-xs font-bold uppercase ${
                        iss.severity === "high"
                          ? "bg-red-100 text-red-900"
                          : iss.severity === "medium"
                          ? "bg-amber-100 text-amber-900"
                          : "bg-slate-100 text-slate-800"
                      }`}
                    >
                      {iss.severity}
                    </span>
                    <span className="font-mono text-xs text-neutral-500">{iss.table_name}</span>
                    <h3 className="text-base font-semibold">{iss.title}</h3>
                  </div>
                  <span className="font-mono text-sm font-bold text-[#C45C26]">
                    {iss.affected_count} / {iss.total_count} rows
                  </span>
                </div>
                <div className="mt-2 grid grid-cols-1 gap-3 md:grid-cols-2 text-sm">
                  <div className="rounded-xl bg-[#F7F7F5] p-3">
                    <div className="text-xs font-bold uppercase text-neutral-500">How Engine Handled It</div>
                    <p className="mt-1 text-neutral-800">{iss.handling_policy}</p>
                  </div>
                  <div className="rounded-xl bg-[#F7F7F5] p-3">
                    <div className="text-xs font-bold uppercase text-neutral-500">Effect on Score</div>
                    <p className="mt-1 text-neutral-800">{iss.score_impact}</p>
                  </div>
                </div>
                <details className="mt-3 text-xs">
                  <summary className="cursor-pointer font-semibold text-[#C45C26]">
                    View example raw records
                  </summary>
                  <pre className="mt-2 overflow-x-auto rounded-lg bg-[#1A1A1A] p-3 text-neutral-200">
                    {JSON.stringify(iss.examples, null, 2)}
                  </pre>
                </details>
              </div>
            ))}
          </div>
        </div>
      )}

      {sub === "suppliers" && (
        <div className="rounded-2xl border border-black/10 bg-white p-5 shadow-sm">
          <h2 className="text-xl font-semibold">Supplier Scorecard (Promised vs Actual · Before {asOf})</h2>
          <p className="text-sm text-neutral-600 mb-4">
            Empirical delay = usable date (GRN + IQC pass) minus PO promised date. Quality pass rate uses Beta-Binomial shrinkage toward global mean.
          </p>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-black/10 text-xs uppercase text-neutral-500">
                <tr>
                  <th className="py-2.5 pr-3">Vendor</th>
                  <th className="py-2.5 pr-3">Lane</th>
                  <th className="py-2.5 pr-3 text-right">Deliveries</th>
                  <th className="py-2.5 pr-3 text-right">Median Delay</th>
                  <th className="py-2.5 pr-3 text-right">P90 Delay</th>
                  <th className="py-2.5 pr-3 text-right">On-Time %</th>
                  <th className="py-2.5 pr-3 text-right">Shrunk QC Pass %</th>
                  <th className="py-2.5 text-right">Open POs</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-black/5">
                {sups.map((s) => (
                  <tr key={s.vendor_id} className="hover:bg-[#F7F7F5]">
                    <td className="py-2.5 pr-3">
                      <span className="font-mono text-xs text-neutral-500 mr-1.5">{s.vendor_id}</span>
                      <span className="font-semibold">{s.name}</span>
                    </td>
                    <td className="py-2.5 pr-3 text-xs">{s.lane} ({s.country})</td>
                    <td className="py-2.5 pr-3 text-right tabular-nums">{s.n_deliveries}</td>
                    <td className="py-2.5 pr-3 text-right font-semibold tabular-nums">
                      {s.median_delay_days !== null ? `+${s.median_delay_days}d` : "Unknown"}
                    </td>
                    <td className="py-2.5 pr-3 text-right tabular-nums">
                      {s.p90_delay_days !== null ? `+${s.p90_delay_days}d` : "Unknown"}
                    </td>
                    <td className="py-2.5 pr-3 text-right tabular-nums">
                      {s.on_time_rate_pct !== null ? `${s.on_time_rate_pct}%` : "Unknown"}
                    </td>
                    <td className="py-2.5 pr-3 text-right tabular-nums">{s.shrunk_pass_rate_pct}%</td>
                    <td className="py-2.5 text-right tabular-nums font-semibold">
                      {fmtUnits(s.open_pos_count)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
