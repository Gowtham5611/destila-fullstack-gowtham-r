import { useQuery } from "@tanstack/react-query";
import { api } from "../api/client";
import { fmtInr, fmtPct, fmtUnits } from "../utils/format";
import { EmptyStateCard, ErrorRetryCard, SkeletonCards, SkeletonTable } from "./QueryState";

interface Props {
  asOf: string;
  month: string;
  onUseJanDefaults: () => void;
  onInspectOrder: (soId: string) => void;
  onInspectPo: (poId: string) => void;
}

export function StartNowView({ asOf, month, onUseJanDefaults, onInspectOrder, onInspectPo }: Props) {
  const query = useQuery({
    queryKey: ["start-now", asOf, month],
    queryFn: () => api.getStartNow(asOf, month),
  });

  if (query.isLoading) {
    return (
      <div className="space-y-4">
        <SkeletonCards count={3} />
        <SkeletonTable rows={6} />
      </div>
    );
  }
  if (query.isError) {
    return (
      <ErrorRetryCard
        title="Could not load Start Now procurement queue"
        error={query.error}
        onRetry={() => void query.refetch()}
      />
    );
  }
  const d = query.data;
  if (!d) return <EmptyStateCard title="No Start Now items" body="Try selecting plan 2027-01 as of 2026-12-15." />;

  const items: any[] = d.items || [];
  const isJanTarget = month === "2027-01" && asOf === "2026-12-15";

  return (
    <div className="space-y-5">
      <div className="surface-card rounded-2xl p-5 shadow-sm space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <span className="text-xs font-bold uppercase tracking-wider" style={{ color: "var(--accent-text)" }}>
              Early Procurement Action Queue · Plan {d.month} as of {d.as_of}
            </span>
            <h1 className="text-xl font-semibold mt-0.5">
              Parts Requiring PO Placement or Approval Now ({d.total_items} items)
            </h1>
            <p className="text-sm mt-1" style={{ color: "var(--text-muted)" }}>
              Order-by date = earliest build date minus the vendor&apos;s usable lead time (worst 9-in-10 actual receipt-to-usable time strictly before {d.as_of}). Ranked by customer INR value at risk; unit &amp; INR unlocks match the Chase list identically.
            </p>
          </div>
          {!isJanTarget && (
            <button
              type="button"
              onClick={onUseJanDefaults}
              className="focus-ring min-h-[42px] rounded-xl px-4 py-2 text-sm font-semibold text-white no-print"
              style={{ backgroundColor: "var(--accent)" }}
            >
              Switch to Jan 2027 Plan (as of Dec 15)
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div className="surface-subtle rounded-xl p-4">
            <div className="text-xs font-semibold uppercase" style={{ color: "var(--text-muted)" }}>
              Plan {d.month} Expected Readiness
            </div>
            <div className="mt-1 text-2xl font-bold tabular-nums">{fmtPct(d.headline_metrics?.expected_pct)}</div>
            <div className="text-sm tabular-nums" style={{ color: "var(--text-muted)" }}>
              {fmtUnits(d.headline_metrics?.expected_units)} / {fmtUnits(d.headline_metrics?.planned_units)} units
            </div>
          </div>
          <div className="rounded-xl border p-4" style={{ backgroundColor: "var(--danger-bg)", borderColor: "var(--danger-border)", color: "var(--danger)" }}>
            <div className="text-xs font-semibold uppercase">Overdue to Order / Approve</div>
            <div className="mt-1 text-2xl font-bold tabular-nums">{d.overdue_count} of {d.total_items}</div>
            <div className="text-sm">Past calculated Order-by date as of {d.as_of}</div>
          </div>
          <div className="surface-subtle rounded-xl p-4">
            <div className="text-xs font-semibold uppercase" style={{ color: "var(--text-muted)" }}>
              Overdue Order Value Unlocked
            </div>
            <div className="mt-1 text-2xl font-bold tabular-nums">{fmtInr(d.overdue_value_inr)}</div>
            <div className="text-sm" style={{ color: "var(--text-muted)" }}>Ranked highest INR impact first</div>
          </div>
        </div>
      </div>

      {items.length === 0 ? (
        <EmptyStateCard
          title="No missing or unapproved PO parts in this plan"
          body={`All open requirements in ${d.month} already have approved POs or stock as of ${d.as_of}.`}
        />
      ) : (
        <div className="surface-card rounded-2xl p-5 shadow-sm overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b text-sm uppercase" style={{ borderColor: "var(--border-hair)", color: "var(--text-muted)" }}>
              <tr>
                <th className="py-2.5 pr-3">Urgency</th>
                <th className="py-2.5 pr-3">Part &amp; Blocker</th>
                <th className="py-2.5 pr-3">Vendor &amp; Lead Time</th>
                <th className="py-2.5 pr-3">Order-by Date</th>
                <th className="py-2.5 pr-3">Build Date</th>
                <th className="py-2.5 pr-3">Owner</th>
                <th className="py-2.5 pr-3 text-right">Units</th>
                <th className="py-2.5 text-right">Value at Risk</th>
              </tr>
            </thead>
            <tbody className="divide-y" style={{ borderColor: "var(--border-hair)" }}>
              {items.map((it) => (
                <tr key={it.action_id}>
                  <td className="py-3 pr-3 whitespace-nowrap">
                    {it.is_overdue ? (
                      <span
                        className="inline-flex items-center rounded-full border px-2.5 py-0.5 text-sm font-semibold tabular-nums"
                        style={{ color: "var(--danger)", backgroundColor: "var(--danger-bg)", borderColor: "var(--danger-border)" }}
                      >
                        Overdue {it.days_overdue}d
                      </span>
                    ) : (
                      <span
                        className="inline-flex items-center rounded-full border px-2.5 py-0.5 text-sm font-semibold"
                        style={{ color: "var(--warn)", backgroundColor: "var(--warn-bg)", borderColor: "var(--warn-border)" }}
                      >
                        Act soon
                      </span>
                    )}
                  </td>
                  <td className="py-3 pr-3">
                    <div className="font-mono font-semibold">{it.rm_code}</div>
                    <div className="text-sm" style={{ color: "var(--text-muted)" }}>{it.rm_name}</div>
                    <div className="mt-0.5 text-sm">
                      {it.po_id ? (
                        <button
                          type="button"
                          onClick={() => onInspectPo(it.po_id)}
                          className="focus-ring font-semibold hover:underline"
                          style={{ color: "var(--accent-text)" }}
                        >
                          {it.blocker_label}
                        </button>
                      ) : (
                        <span>{it.blocker_label}</span>
                      )}
                    </div>
                    <div className="mt-1 flex flex-wrap gap-1">
                      {(it.affected_orders || []).slice(0, 3).map((so: string) => (
                        <button
                          key={so}
                          type="button"
                          onClick={() => onInspectOrder(so)}
                          className="focus-ring surface-subtle rounded px-1.5 py-0.5 font-mono text-sm hover:underline"
                        >
                          {so}
                        </button>
                      ))}
                    </div>
                  </td>
                  <td className="py-3 pr-3">
                    <div className="font-semibold">{it.vendor_name}</div>
                    <div className="text-sm" style={{ color: it.has_enough_history ? "var(--text-muted)" : "var(--warn)" }}>
                      {it.lead_time_display}
                    </div>
                  </td>
                  <td className="py-3 pr-3 font-mono font-bold tabular-nums whitespace-nowrap" style={{ color: it.is_overdue ? "var(--danger)" : "var(--text-ink)" }}>
                    {it.order_by_date}
                  </td>
                  <td className="py-3 pr-3 font-mono tabular-nums whitespace-nowrap">{it.earliest_build_date}</td>
                  <td className="py-3 pr-3">
                    <div className="font-semibold">{it.owner}</div>
                    <div className="text-sm" style={{ color: "var(--text-muted)" }}>{it.owner_role}</div>
                  </td>
                  <td className="py-3 pr-3 text-right font-bold tabular-nums whitespace-nowrap" style={{ color: "var(--accent-text)" }}>
                    +{fmtUnits(it.units_unlocked)}
                  </td>
                  <td className="py-3 text-right font-semibold tabular-nums whitespace-nowrap" style={{ color: "var(--ok)" }}>
                    {it.value_unlocked_inr !== null ? fmtInr(it.value_unlocked_inr) : "Unknown"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
