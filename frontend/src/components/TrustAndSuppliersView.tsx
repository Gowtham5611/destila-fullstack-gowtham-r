import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "../api/client";
import { fmtUnits } from "../utils/format";
import { ErrorRetryCard, SkeletonCards, SkeletonTable } from "./QueryState";

export function TrustAndSuppliersView({
  asOf,
  month,
  initialSub,
}: {
  asOf: string;
  month: string;
  initialSub: "trust" | "suppliers";
}) {
  const [subOverride, setSubOverride] = useState<{ base: "trust" | "suppliers"; value: "trust" | "suppliers" } | null>(null);
  const sub = subOverride && subOverride.base === initialSub ? subOverride.value : initialSub;
  const setSub = (value: "trust" | "suppliers") => setSubOverride({ base: initialSub, value });

  const dqQuery = useQuery({
    queryKey: ["data-quality", asOf, month],
    queryFn: () => api.getDataQuality(asOf, month),
  });

  const supQuery = useQuery({
    queryKey: ["suppliers", asOf, month],
    queryFn: () => api.getSuppliers(asOf, month),
  });

  if (dqQuery.isLoading || supQuery.isLoading) {
    return (
      <div className="space-y-4">
        <SkeletonCards count={3} />
        <SkeletonTable rows={6} />
      </div>
    );
  }
  if (dqQuery.isError) return <ErrorRetryCard error={dqQuery.error} onRetry={() => void dqQuery.refetch()} />;
  if (supQuery.isError) return <ErrorRetryCard error={supQuery.error} onRetry={() => void supQuery.refetch()} />;

  const dq = dqQuery.data;
  const sups: any[] = supQuery.data?.suppliers || [];

  const sevStyle = (s: string) =>
    s === "high"
      ? { color: "var(--danger)", backgroundColor: "var(--danger-bg)", borderColor: "var(--danger-border)" }
      : s === "medium"
      ? { color: "var(--warn)", backgroundColor: "var(--warn-bg)", borderColor: "var(--warn-border)" }
      : { color: "var(--text-muted)", backgroundColor: "var(--bg-surface-2)", borderColor: "var(--border-hair)" };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => setSub("trust")}
          className="focus-ring min-h-[44px] rounded-xl px-4 py-2 text-sm font-semibold"
          style={
            sub === "trust"
              ? { backgroundColor: "var(--bg-hero)", color: "var(--text-hero)" }
              : { backgroundColor: "var(--bg-surface)", border: "1px solid var(--border-hair)", color: "var(--text-ink)" }
          }
        >
          Data Trust Center ({dq?.issues?.length ?? 0} checks)
        </button>
        <button
          type="button"
          onClick={() => setSub("suppliers")}
          className="focus-ring min-h-[44px] rounded-xl px-4 py-2 text-sm font-semibold"
          style={
            sub === "suppliers"
              ? { backgroundColor: "var(--bg-hero)", color: "var(--text-hero)" }
              : { backgroundColor: "var(--bg-surface)", border: "1px solid var(--border-hair)", color: "var(--text-ink)" }
          }
        >
          Suppliers ({sups.length} vendors)
        </button>
      </div>

      {sub === "trust" && dq && (
        <div className="space-y-4">
          <div className="surface-card rounded-2xl p-5 shadow-sm space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h1 className="text-xl font-semibold">Data Trust Center ({month})</h1>
                <p className="text-sm" style={{ color: "var(--text-muted)" }}>{dq.confidence.summary}</p>
              </div>
              <div className="rounded-xl px-4 py-2.5 text-right" style={{ backgroundColor: "var(--bg-hero)", color: "var(--text-hero)" }}>
                <div className="text-xs" style={{ color: "var(--text-hero-muted)" }}>Headline Confidence</div>
                <div className="text-lg font-bold">
                  {dq.confidence.level} ({dq.confidence.score_pct}%)
                </div>
              </div>
            </div>

            {/* Freshness Strip */}
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 text-sm">
              <div className="surface-subtle rounded-xl p-3">
                <div className="text-xs" style={{ color: "var(--text-muted)" }}>Latest Stock Snapshot</div>
                <div className="font-semibold tabular-nums">{dq.freshness?.latest_snapshot_date ?? "None (Unknown)"}</div>
              </div>
              <div className="surface-subtle rounded-xl p-3">
                <div className="text-xs" style={{ color: "var(--text-muted)" }}>Snapshot Age vs As-Of</div>
                <div className="font-semibold tabular-nums">
                  {dq.freshness?.snapshot_age_days !== null ? `${dq.freshness.snapshot_age_days} day(s)` : "Unknown"}
                </div>
              </div>
              <div className="surface-subtle rounded-xl p-3">
                <div className="text-xs" style={{ color: "var(--text-muted)" }}>Actual Builds Through</div>
                <div className="font-semibold tabular-nums">{dq.freshness?.actuals_end_date}</div>
              </div>
              <div className="surface-subtle rounded-xl p-3">
                <div className="text-xs" style={{ color: "var(--text-muted)" }}>Inbox Export Date</div>
                <div className="font-semibold tabular-nums">{dq.freshness?.inbox_export_date}</div>
              </div>
            </div>
          </div>

          {/* Model Card */}
          <div className="surface-card rounded-2xl p-5 shadow-sm space-y-4">
            <div>
              <span className="text-xs font-bold uppercase tracking-wider" style={{ color: "var(--accent-text)" }}>
                Model Card · Readiness &amp; Supplier Risk Engine
              </span>
              <h2 className="text-lg font-semibold mt-0.5">How the Model Works, Assumptions, Parameters &amp; Limits</h2>
            </div>
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2 text-sm">
              <div className="surface-subtle rounded-xl p-4 space-y-1.5">
                <div className="text-xs font-bold uppercase" style={{ color: "var(--text-muted)" }}>Core Assumptions</div>
                <ul className="list-disc pl-4 space-y-1 text-xs">
                  <li>Only BOM lines marked <code>approved</code> are usable; <code>pending</code> BOM lines block finished builds at 0.</li>
                  <li>Warehouse stock with an <code>so_id</code> is strictly reserved for that order; free stock allocates deterministically by earliest due date first.</li>
                  <li>Receipts awaiting quality check are 0% buildable today; future readiness uses empirical IQC clearance lag &times; shrunk vendor pass rate.</li>
                  <li>Multiple material lines on the same PO share a single random arrival draw in Monte Carlo (same truck correlation).</li>
                </ul>
              </div>
              <div className="surface-subtle rounded-xl p-4 space-y-1.5">
                <div className="text-xs font-bold uppercase" style={{ color: "var(--text-muted)" }}>Key Parameters (v2 Calibrated)</div>
                <ul className="list-disc pl-4 space-y-1 text-xs">
                  <li><strong>Vendor delay shrinkage (k=10):</strong> Low-volume vendors blend toward Domestic/Import lane delay distributions.</li>
                  <li><strong>QC pass prior (alpha=500 u):</strong> Beta-Binomial smoothing stabilizes pass rates for small sample vendors.</li>
                  <li><strong>Draft PO conversion (0.65) + lag (+2d):</strong> Unapproved POs suffer lead-time delay and non-approval risk.</li>
                  <li><strong>Monte Carlo (500 fixed-seed trials, seed=42):</strong> Reproducible P10–P90 band and order Safe-to-Promise (&ge;90%) date.</li>
                </ul>
              </div>
              <div className="surface-subtle rounded-xl p-4 space-y-1.5">
                <div className="text-xs font-bold uppercase" style={{ color: "var(--text-muted)" }}>Known Limits</div>
                <ul className="list-disc pl-4 space-y-1 text-xs">
                  <li>Models material readiness, not daily assembly-line machine hours or labor capacity constraints.</li>
                  <li>Gate arrivals prior to GRN booking remain hidden when <code>grn_date &gt;= as_of</code> to enforce strict zero leakage.</li>
                  <li>Chase actions rank single-blocker unlocks independently rather than joint multi-part bundles.</li>
                </ul>
              </div>
              <div className="surface-subtle rounded-xl p-4 space-y-1.5">
                <div className="text-xs font-bold uppercase" style={{ color: "var(--text-muted)" }}>Automated Test &amp; Verification Status</div>
                <ul className="list-disc pl-4 space-y-1 text-xs">
                  <li>Strict zero-leakage SQL enforcement tested across POs, approvals, QC checks, actuals, and stock snapshots.</li>
                  <li>Line = Day = Order = Product reconciliation verified across all 5 dashboard `(as_of, plan)` states.</li>
                  <li>Counterfactual delta engine verified equal to full model re-runs; fixed MC seed tested identical across calls.</li>
                  <li>Freshness ({asOf}): stock snapshot <strong>{dq.freshness?.latest_snapshot_date ?? "None"}</strong>, actuals through <strong>{dq.freshness?.actuals_end_date}</strong>.</li>
                </ul>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4">
            {dq.issues.map((iss: any) => (
              <div key={iss.code} className="surface-card rounded-2xl p-5 shadow-sm">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded-full border px-2.5 py-0.5 text-xs font-bold uppercase" style={sevStyle(iss.severity)}>
                      {iss.severity}
                    </span>
                    <span className="font-mono text-xs" style={{ color: "var(--text-muted)" }}>{iss.table_name}</span>
                    <h3 className="text-base font-semibold">{iss.title}</h3>
                  </div>
                  <span className="font-mono text-sm font-bold" style={{ color: "var(--accent-text)" }}>
                    {iss.affected_count} / {iss.total_count} rows
                  </span>
                </div>
                <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-2 text-sm">
                  <div className="surface-subtle rounded-xl p-3">
                    <div className="text-xs font-bold uppercase" style={{ color: "var(--text-muted)" }}>How We Handled It</div>
                    <p className="mt-1">{iss.handling_policy}</p>
                  </div>
                  <div className="surface-subtle rounded-xl p-3">
                    <div className="text-xs font-bold uppercase" style={{ color: "var(--text-muted)" }}>Effect on Score</div>
                    <p className="mt-1">{iss.score_impact}</p>
                  </div>
                </div>
                <details className="mt-3 text-xs">
                  <summary className="cursor-pointer font-semibold" style={{ color: "var(--accent-text)" }}>
                    View example rows ({Array.isArray(iss.examples) ? Math.min(3, iss.examples.length) : "samples"})
                  </summary>
                  <pre className="mt-2 overflow-x-auto rounded-lg p-3 text-xs" style={{ backgroundColor: "var(--bg-hero)", color: "var(--text-hero)" }}>
                    {JSON.stringify(Array.isArray(iss.examples) ? iss.examples.slice(0, 3) : iss.examples, null, 2)}
                  </pre>
                </details>
              </div>
            ))}
          </div>
        </div>
      )}

      {sub === "suppliers" && (
        <div className="surface-card rounded-2xl p-5 shadow-sm">
          <h1 className="text-xl font-semibold">Supplier Scorecard (Promised vs Actual · Before {asOf})</h1>
          <p className="text-sm mb-1" style={{ color: "var(--text-muted)" }}>
            Vendors with fewer than 10 historical deliveries carry a &ldquo;Low data&rdquo; flag; vendors with 0 deliveries show &ldquo;No history&rdquo; for actuals while the model falls back to the separate assumed lane average column.
          </p>
          <p className="text-xs mb-4 font-medium" style={{ color: "var(--text-muted)" }}>
            Definition: <strong>Received on time</strong> counts GRN date &le; promised date; <strong>Usable on time</strong> requires quality check pass &le; promised date (near 0% on lanes that systematically slip past promise).
          </p>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b text-xs uppercase" style={{ borderColor: "var(--border-hair)", color: "var(--text-muted)" }}>
                <tr>
                  <th className="py-2.5 pr-3">Vendor</th>
                  <th className="py-2.5 pr-3">Lane</th>
                  <th className="py-2.5 pr-3 text-right">Deliveries</th>
                  <th className="py-2.5 pr-3 text-right">Median Delay</th>
                  <th className="py-2.5 pr-3 text-right">P90 Delay</th>
                  <th className="py-2.5 pr-3 text-right">Received On Time</th>
                  <th className="py-2.5 pr-3 text-right">Usable On Time</th>
                  <th className="py-2.5 pr-3 text-right">Quality Pass</th>
                  <th className="py-2.5 pr-3 text-right">Assumed (Lane Avg)</th>
                  <th className="py-2.5 text-right">Open POs</th>
                </tr>
              </thead>
              <tbody className="divide-y" style={{ borderColor: "var(--border-hair)" }}>
                {sups.map((s) => {
                  const noHist = (s.n_deliveries ?? 0) === 0;
                  return (
                    <tr key={s.vendor_id}>
                      <td className="py-2.5 pr-3">
                        <span className="font-mono text-xs mr-1.5" style={{ color: "var(--text-muted)" }}>{s.vendor_id}</span>
                        <span className="font-semibold">{s.name}</span>
                        {s.low_data && (
                          <span
                            className="ml-2 rounded-full border px-2 py-0.5 text-[11px] font-semibold"
                            style={{ color: "var(--warn)", backgroundColor: "var(--warn-bg)", borderColor: "var(--warn-border)" }}
                          >
                            {noHist ? "No history (0)" : "Low data (<10)"}
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 pr-3 text-xs">{s.lane} ({s.country})</td>
                      <td className="py-2.5 pr-3 text-right tabular-nums">{s.n_deliveries}</td>
                      <td className="py-2.5 pr-3 text-right font-semibold tabular-nums">
                        {!noHist && s.median_delay_days !== null ? `+${s.median_delay_days}d` : "No history"}
                      </td>
                      <td className="py-2.5 pr-3 text-right tabular-nums">
                        {!noHist && s.p90_delay_days !== null ? `+${s.p90_delay_days}d` : "No history"}
                      </td>
                      <td className="py-2.5 pr-3 text-right tabular-nums">
                        {s.received_on_time_rate_pct !== null && s.received_on_time_rate_pct !== undefined
                          ? `${s.received_on_time_rate_pct}%`
                          : "No history"}
                      </td>
                      <td className="py-2.5 pr-3 text-right tabular-nums">
                        {!noHist && s.on_time_rate_pct !== null ? `${s.on_time_rate_pct}%` : "No history"}
                      </td>
                      <td className="py-2.5 pr-3 text-right tabular-nums">
                        {!noHist && s.quality_pass_rate_pct !== null && s.quality_pass_rate_pct !== undefined
                          ? `${s.quality_pass_rate_pct}%`
                          : "No history"}
                      </td>
                      <td className="py-2.5 pr-3 text-right tabular-nums text-xs" style={{ color: "var(--text-muted)" }}>
                        +{s.assumed_lane_delay_days ?? 0}d · {s.assumed_lane_pass_rate_pct ?? s.shrunk_pass_rate_pct}% QC
                      </td>
                      <td className="py-2.5 text-right tabular-nums font-semibold">
                        {fmtUnits(s.open_pos_count)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
