import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "../api/client";
import type { DashboardResponse, PlanLineDetail } from "../types/api";
import { fmtInr, fmtPct, fmtUnits } from "../utils/format";
import { EmptyStateCard, ErrorRetryCard, SkeletonTable } from "./QueryState";
import { StatusBadge } from "./StatusBadge";

export type DrillNode =
  | { level: "month" }
  | { level: "day"; day: string }
  | { level: "order"; soId: string }
  | { level: "product"; fgCode: string }
  | { level: "material"; rmCode: string }
  | { level: "po"; poId: string };

interface Props {
  asOf: string;
  month: string;
  dashboard: DashboardResponse;
  node: DrillNode;
  onNavigate: (n: DrillNode) => void;
}

export function DrilldownView({ asOf, month, dashboard, node, onNavigate }: Props) {
  const [selectedLine, setSelectedLine] = useState<PlanLineDetail | null>(null);

  const query = useQuery({
    queryKey: ["drill", asOf, month, node],
    enabled: node.level !== "month",
    queryFn: async () => {
      if (node.level === "day") return api.getDayDetail(asOf, month, node.day);
      if (node.level === "order") return api.getOrderDetail(asOf, month, node.soId);
      if (node.level === "product") return api.getProductDetail(asOf, month, node.fgCode);
      if (node.level === "material") return api.getMaterialDetail(asOf, month, node.rmCode);
      if (node.level === "po") return api.getPoDetail(asOf, month, node.poId);
      return null;
    },
  });

  return (
    <div className="space-y-5">
      {/* Sticky Breadcrumb */}
      <nav
        aria-label="Drill-down breadcrumb"
        className="surface-card sticky top-[62px] z-20 flex flex-wrap items-center gap-2 rounded-xl px-4 py-3 text-sm shadow-sm"
      >
        <span className="text-xs font-semibold uppercase tracking-wider mr-1" style={{ color: "var(--text-muted)" }}>
          Drill Path:
        </span>
        <button
          type="button"
          onClick={() => onNavigate({ level: "month" })}
          className="focus-ring min-h-[36px] rounded px-1.5 font-semibold"
          style={{ color: node.level === "month" ? "var(--text-ink)" : "var(--accent-text)" }}
        >
          Month ({month})
        </button>
        {node.level !== "month" && (
          <>
            <span aria-hidden="true" style={{ color: "var(--text-muted)" }}>›</span>
            <span className="font-semibold">
              {node.level === "day" && `Day ${node.day}`}
              {node.level === "order" && `Order ${node.soId}`}
              {node.level === "product" && `Product ${node.fgCode}`}
              {node.level === "material" && `Part ${node.rmCode}`}
              {node.level === "po" && `PO ${node.poId}`}
            </span>
          </>
        )}
        {selectedLine && (
          <>
            <span aria-hidden="true" style={{ color: "var(--text-muted)" }}>›</span>
            <span className="font-semibold">
              Parts ({selectedLine.fg_code} on {selectedLine.build_date})
            </span>
          </>
        )}
      </nav>

      {query.isLoading && <SkeletonTable rows={6} />}
      {query.isError && <ErrorRetryCard error={query.error} onRetry={() => void query.refetch()} />}

      {/* MONTH PICKER LEVEL */}
      {node.level === "month" && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <div className="surface-card rounded-2xl p-5 shadow-sm">
            <h2 className="text-lg font-semibold">Pick a Build Day ({month})</h2>
            <div className="mt-3 max-h-96 overflow-y-auto divide-y" style={{ borderColor: "var(--border-hair)" }}>
              {dashboard.days.map((d) => (
                <button
                  key={d.build_date}
                  type="button"
                  onClick={() => onNavigate({ level: "day", day: d.build_date })}
                  className="focus-ring flex w-full min-h-[48px] items-center justify-between py-2.5 px-2 text-left rounded hover:opacity-85"
                >
                  <div>
                    <div className="font-mono text-sm font-semibold" style={{ color: "var(--accent-text)" }}>
                      {d.build_date}
                    </div>
                    <div className="text-xs" style={{ color: "var(--text-muted)" }}>
                      {d.why_sentence}
                    </div>
                  </div>
                  <div className="ml-3 shrink-0 text-right tabular-nums">
                    <StatusBadge
                      pct={d.metrics.expected_pct}
                      blocker={d.primary_blocker}
                      planned={d.metrics.planned_units}
                      expected={d.metrics.expected_units}
                    />
                    <div className="mt-0.5 text-xs" style={{ color: "var(--text-muted)" }}>
                      {fmtUnits(d.metrics.planned_units)} u
                    </div>
                  </div>
                </button>
              ))}
              {dashboard.days.length === 0 && (
                <EmptyStateCard title="No build days" body={`No planned build dates found in ${month}.`} />
              )}
            </div>
          </div>

          <div className="surface-card rounded-2xl p-5 shadow-sm">
            <h2 className="text-lg font-semibold">Pick a Sales Order ({month})</h2>
            <div className="mt-3 max-h-96 overflow-y-auto divide-y" style={{ borderColor: "var(--border-hair)" }}>
              {dashboard.orders.map((o) => (
                <button
                  key={o.so_id}
                  type="button"
                  onClick={() => onNavigate({ level: "order", soId: o.so_id })}
                  className="focus-ring flex w-full min-h-[52px] items-center justify-between py-2.5 px-2 text-left rounded hover:opacity-85"
                >
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-sm font-semibold" style={{ color: "var(--accent-text)" }}>
                        {o.so_id}
                      </span>
                      <span className="text-sm font-medium">{o.customer_name}</span>
                      <StatusBadge
                        pct={o.metrics.expected_pct}
                        blocker={o.primary_blocker}
                        planned={o.metrics.planned_units}
                        expected={o.metrics.expected_units}
                      />
                    </div>
                    <div className="mt-0.5 text-xs" style={{ color: "var(--text-muted)" }}>
                      {o.why_sentence}
                    </div>
                  </div>
                  <div className="ml-3 shrink-0 text-right tabular-nums text-xs" style={{ color: "var(--text-muted)" }}>
                    {fmtInr(o.metrics.value_at_risk_inr)} risk
                  </div>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* DAY / ORDER / PRODUCT LEVEL */}
      {!query.isLoading && query.data && (node.level === "day" || node.level === "order" || node.level === "product") && (
        <div className="space-y-5">
          {(() => {
            const detail = query.data;
            const lines: PlanLineDetail[] =
              node.level === "day" ? detail.days?.[0]?.lines ?? [] : detail.lines ?? [];
            const activeLine =
              (selectedLine && lines.find((x) => x.plan_line_id === selectedLine.plan_line_id)) ??
              lines.find((l) => !l.is_past) ??
              lines[0] ??
              null;

            return (
              <>
                <div className="surface-card rounded-2xl p-5 shadow-sm">
                  <div className="mb-3">
                    <h2 className="text-lg font-semibold">
                      {node.level === "day" && `Build Schedule for ${node.day}`}
                      {node.level === "order" && `${detail.so_id} · ${detail.customer_name} (Due ${detail.due_date})`}
                      {node.level === "product" && `${detail.fg_code} · ${detail.fg_name}`}
                    </h2>
                    {node.level === "order" && (
                      <div className="mt-1 mb-1 flex flex-wrap items-center gap-2 text-xs">
                        <span
                          className="rounded-full border px-2.5 py-0.5 font-semibold"
                          style={{
                            borderColor: detail.safe_to_promise_date ? "var(--ok-border)" : "var(--warn-border)",
                            backgroundColor: detail.safe_to_promise_date ? "var(--ok-bg)" : "var(--warn-bg)",
                            color: detail.safe_to_promise_date ? "var(--ok)" : "var(--warn)",
                          }}
                        >
                          Safe-to-Promise (&ge;90%): {detail.safe_to_promise_date ?? "Uncertain / blocked"}
                        </span>
                        {detail.safe_to_promise_note && (
                          <span style={{ color: "var(--text-muted)" }}>{detail.safe_to_promise_note}</span>
                        )}
                      </div>
                    )}
                    <p className="text-sm" style={{ color: "var(--text-muted)" }}>
                      {node.level === "day" ? detail.days?.[0]?.why_sentence : detail.why_sentence}
                    </p>
                  </div>

                  {/* Mobile Cards */}
                  <div className="space-y-2.5 md:hidden">
                    {lines.map((l) => (
                      <button
                        key={l.plan_line_id}
                        type="button"
                        onClick={() => setSelectedLine(l)}
                        className="surface-subtle w-full rounded-xl border p-3 text-left space-y-1"
                        style={{
                          borderColor:
                            activeLine?.plan_line_id === l.plan_line_id ? "var(--accent)" : "var(--border-hair)",
                        }}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono text-xs font-bold">
                            {l.build_date} · {l.so_id} · {l.fg_code}
                          </span>
                          <StatusBadge
                            pct={(l.expected_units / Math.max(1, l.planned_qty)) * 100}
                            blocker={l.primary_blocker}
                            planned={l.planned_qty}
                            expected={l.expected_units}
                          />
                        </div>
                        <div className="text-sm tabular-nums">
                          Expected: <strong>{fmtUnits(l.expected_units)}</strong> / {fmtUnits(l.planned_qty)}
                        </div>
                        <div className="text-xs" style={{ color: "var(--text-muted)" }}>
                          {l.why_sentence}
                        </div>
                      </button>
                    ))}
                  </div>

                  {/* Desktop Table */}
                  <div className="hidden md:block overflow-x-auto">
                    <table className="w-full text-left text-sm">
                      <thead className="border-b text-sm uppercase" style={{ borderColor: "var(--border-hair)", color: "var(--text-muted)" }}>
                        <tr>
                          <th className="py-2 pr-3">Build Date</th>
                          <th className="py-2 pr-3">Order</th>
                          <th className="py-2 pr-3">Product</th>
                          <th className="py-2 pr-3 text-right">Planned</th>
                          <th className="py-2 pr-3 text-right">Today</th>
                          <th className="py-2 pr-3 text-right">Expected</th>
                          <th className="py-2 pr-3">Status</th>
                          <th className="py-2">Why</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y" style={{ borderColor: "var(--border-hair)" }}>
                        {lines.map((l) => (
                          <tr
                            key={l.plan_line_id}
                            onClick={() => setSelectedLine(l)}
                            className="cursor-pointer"
                            style={{
                              backgroundColor:
                                activeLine?.plan_line_id === l.plan_line_id ? "var(--accent-soft)" : undefined,
                            }}
                          >
                            <td className="py-2.5 pr-3 font-mono text-sm whitespace-nowrap">{l.build_date}</td>
                            <td className="py-2.5 pr-3 whitespace-nowrap">
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onNavigate({ level: "order", soId: l.so_id });
                                }}
                                className="focus-ring font-mono font-semibold hover:underline"
                                style={{ color: "var(--accent-text)" }}
                              >
                                {l.so_id}
                              </button>
                            </td>
                            <td className="py-2.5 pr-3 whitespace-nowrap">
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onNavigate({ level: "product", fgCode: l.fg_code });
                                }}
                                className="focus-ring font-mono font-semibold hover:underline"
                              >
                                {l.fg_code}
                              </button>
                            </td>
                            <td className="py-2.5 pr-3 text-right tabular-nums">{fmtUnits(l.planned_qty)}</td>
                            <td className="py-2.5 pr-3 text-right tabular-nums">{fmtUnits(l.can_build_today_units)}</td>
                            <td className="py-2.5 pr-3 text-right font-semibold tabular-nums">{fmtUnits(l.expected_units)}</td>
                            <td className="py-2.5 pr-3">
                              <StatusBadge
                                pct={(l.expected_units / Math.max(1, l.planned_qty)) * 100}
                                blocker={l.primary_blocker}
                                planned={l.planned_qty}
                                expected={l.expected_units}
                              />
                            </td>
                            <td className="py-2.5 text-sm" style={{ color: "var(--text-muted)" }}>
                              {l.why_sentence}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>

                {/* BOM Parts Breakdown */}
                {activeLine && !activeLine.is_past && (
                  <div className="surface-card rounded-2xl p-5 shadow-sm">
                    <h3 className="text-base font-semibold">
                      Parts Needed for {activeLine.so_id} · {activeLine.fg_code} ({activeLine.build_date})
                    </h3>
                    <p className="text-sm mb-3" style={{ color: "var(--text-muted)" }}>
                      Click any Part to inspect stock &amp; PO coverage, or click a PO badge to inspect supplier history.
                    </p>
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-sm">
                        <thead className="border-b text-sm uppercase" style={{ borderColor: "var(--border-hair)", color: "var(--text-muted)" }}>
                          <tr>
                            <th className="py-2 pr-3">Part</th>
                            <th className="py-2 pr-3 text-right">Needed</th>
                            <th className="py-2 pr-3 text-right">Stock Now</th>
                            <th className="py-2 pr-3 text-right">In Quality Check</th>
                            <th className="py-2 pr-3 text-right">Incoming Exp.</th>
                            <th className="py-2 pr-3">Stage</th>
                            <th className="py-2 pr-3">Owner</th>
                            <th className="py-2 pr-3">Open POs</th>
                            <th className="py-2">Why</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y" style={{ borderColor: "var(--border-hair)" }}>
                          {activeLine.parts.map((p) => (
                            <tr
                              key={p.rm_code}
                              style={p.limiting_factor ? { backgroundColor: "var(--danger-bg)" } : undefined}
                            >
                              <td className="py-2.5 pr-3">
                                <button
                                  type="button"
                                  onClick={() => onNavigate({ level: "material", rmCode: p.rm_code })}
                                  className="focus-ring font-mono font-semibold hover:underline text-left"
                                  style={{ color: "var(--accent-text)" }}
                                >
                                  {p.rm_code}
                                </button>
                                <div className="text-sm" style={{ color: "var(--text-muted)" }}>
                                  {p.rm_name}
                                </div>
                              </td>
                              <td className="py-2.5 pr-3 text-right tabular-nums">{fmtUnits(p.required_qty)}</td>
                              <td className="py-2.5 pr-3 text-right tabular-nums">{fmtUnits(p.usable_now)}</td>
                              <td className="py-2.5 pr-3 text-right tabular-nums">{fmtUnits(p.in_iqc_qty)}</td>
                              <td className="py-2.5 pr-3 text-right tabular-nums">{p.incoming_expected.toFixed(1)}</td>
                              <td className="py-2.5 pr-3 text-sm font-semibold">
                                {p.limiting_factor ? `BOTTLENECK · ${p.stage}` : p.stage}
                              </td>
                              <td className="py-2.5 pr-3 text-sm">{p.owner}</td>
                              <td className="py-2.5 pr-3">
                                <div className="flex flex-wrap gap-1">
                                  {p.po_links.map((lk) => (
                                    <button
                                      key={lk.po_line_id}
                                      type="button"
                                      onClick={() => onNavigate({ level: "po", poId: lk.po_id })}
                                      className="focus-ring min-h-[32px] rounded px-2 py-0.5 font-mono text-sm text-white"
                                      style={{ backgroundColor: "var(--bg-hero)" }}
                                    >
                                      {lk.po_id}
                                    </button>
                                  ))}
                                </div>
                              </td>
                              <td className="py-2.5 text-sm max-w-xs" style={{ color: "var(--text-muted)" }}>
                                {p.reason}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}
              </>
            );
          })()}
        </div>
      )}

      {/* MATERIAL LEVEL */}
      {!query.isLoading && query.data && node.level === "material" && (
        <div className="space-y-5">
          <div className="surface-card rounded-2xl p-5 shadow-sm">
            <h2 className="text-lg font-semibold">
              {query.data.rm_code} · {query.data.rm_name} ({query.data.uom})
            </h2>
            <div className="mt-3 grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div className="surface-subtle rounded-xl p-3">
                <div className="text-xs" style={{ color: "var(--text-muted)" }}>Snapshot Date</div>
                <div className="text-base font-semibold">{query.data.snapshot_date ?? "Unknown (no snapshot)"}</div>
              </div>
              <div className="surface-subtle rounded-xl p-3">
                <div className="text-xs" style={{ color: "var(--text-muted)" }}>Free Stock</div>
                <div className="text-base font-semibold tabular-nums">{fmtUnits(query.data.free_stock)}</div>
              </div>
              <div className="surface-subtle rounded-xl p-3">
                <div className="text-xs" style={{ color: "var(--text-muted)" }}>Reserved Stock Lots</div>
                <div className="text-base font-semibold tabular-nums">{query.data.reserved_stock.length} order(s)</div>
              </div>
            </div>
          </div>

          <div className="surface-card rounded-2xl p-5 shadow-sm">
            <h3 className="text-base font-semibold mb-3">Purchase Orders for {query.data.rm_code}</h3>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b text-sm uppercase" style={{ borderColor: "var(--border-hair)", color: "var(--text-muted)" }}>
                  <tr>
                    <th className="py-2 pr-3">PO</th>
                    <th className="py-2 pr-3">Vendor</th>
                    <th className="py-2 pr-3">Order</th>
                    <th className="py-2 pr-3">Promised</th>
                    <th className="py-2 pr-3 text-right">Ordered</th>
                    <th className="py-2 pr-3 text-right">Passed</th>
                    <th className="py-2 pr-3 text-right">Waiting Quality</th>
                    <th className="py-2">Approved</th>
                  </tr>
                </thead>
                <tbody className="divide-y" style={{ borderColor: "var(--border-hair)" }}>
                  {query.data.po_lines.map((pl: any) => (
                    <tr key={pl.po_line_id}>
                      <td className="py-2.5 pr-3">
                        <button
                          type="button"
                          onClick={() => onNavigate({ level: "po", poId: pl.po_id })}
                          className="focus-ring font-mono font-semibold hover:underline"
                          style={{ color: "var(--accent-text)" }}
                        >
                          {pl.po_id}
                        </button>
                      </td>
                      <td className="py-2.5 pr-3">{pl.vendor_name}</td>
                      <td className="py-2.5 pr-3 font-mono text-sm">{pl.so_id ?? "Free"}</td>
                      <td className="py-2.5 pr-3 tabular-nums">{pl.promised_date}</td>
                      <td className="py-2.5 pr-3 text-right tabular-nums">{fmtUnits(pl.ordered_qty)}</td>
                      <td className="py-2.5 pr-3 text-right tabular-nums">{fmtUnits(pl.passed_qty)}</td>
                      <td className="py-2.5 pr-3 text-right tabular-nums">{fmtUnits(pl.waiting_iqc_qty)}</td>
                      <td className="py-2.5 text-sm">{pl.approved_at ? "Approved" : "Awaiting approval"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* PO & SUPPLIER LEVEL */}
      {!query.isLoading && query.data && node.level === "po" && (
        <div className="surface-card rounded-2xl p-5 shadow-sm space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-lg font-semibold">
                {query.data.po_id} · {query.data.vendor.name} ({query.data.vendor.lane} route)
              </h2>
              <p className="text-sm" style={{ color: "var(--text-muted)" }}>
                Buyer: <strong>{query.data.buyer}</strong> · Created: {query.data.created_at} ·{" "}
                {query.data.approved_at ? `Approved: ${query.data.approved_at}` : "NOT APPROVED (Draft)"} · Billing:{" "}
                {query.data.currency}
              </p>
            </div>
            <div className="surface-subtle rounded-xl px-4 py-2 text-right text-sm">
              <div>
                Vendor median delay: <strong>{query.data.vendor.median_delay_days ?? "Unknown"}d</strong>
              </div>
              <div>
                Quality pass rate: <strong>{fmtPct(query.data.vendor.shrunk_pass_rate_pct)}</strong>
              </div>
            </div>
          </div>

          {query.data.same_truck_evidence && (
            <div
              data-testid="same-truck-evidence"
              className="surface-subtle rounded-xl border p-3.5 text-sm"
              style={{ borderColor: "var(--border-hair)" }}
            >
              <div className="text-xs font-bold uppercase tracking-wider" style={{ color: "var(--text-muted)" }}>
                Same-Truck Delivery Evidence (Historical POs Before {asOf})
              </div>
              <p className="mt-1">{query.data.same_truck_evidence.explanation}</p>
            </div>
          )}

          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b text-sm uppercase" style={{ borderColor: "var(--border-hair)", color: "var(--text-muted)" }}>
                <tr>
                  <th className="py-2 pr-3">Line</th>
                  <th className="py-2 pr-3">Part</th>
                  <th className="py-2 pr-3">Promised</th>
                  <th className="py-2 pr-3 text-right">Days Past Promise</th>
                  <th className="py-2 pr-3 text-right">Ordered</th>
                  <th className="py-2 pr-3 text-right">Passed</th>
                  <th className="py-2 pr-3 text-right">Waiting Quality</th>
                  <th className="py-2 text-right">14d Usable Prob.</th>
                </tr>
              </thead>
              <tbody className="divide-y" style={{ borderColor: "var(--border-hair)" }}>
                {query.data.lines.map((l: any) => (
                  <tr key={l.po_line_id}>
                    <td className="py-2.5 pr-3 font-mono text-sm">{l.po_line_id}</td>
                    <td className="py-2.5 pr-3">
                      <button
                        type="button"
                        onClick={() => onNavigate({ level: "material", rmCode: l.rm_code })}
                        className="focus-ring font-mono font-semibold hover:underline"
                        style={{ color: "var(--accent-text)" }}
                      >
                        {l.rm_code}
                      </button>
                      <div className="text-sm" style={{ color: "var(--text-muted)" }}>{l.rm_name}</div>
                    </td>
                    <td className="py-2.5 pr-3 tabular-nums">{l.promised_date}</td>
                    <td className="py-2.5 pr-3 text-right tabular-nums">
                      {l.days_past_promise > 0 ? `+${l.days_past_promise}d late` : `${l.days_past_promise}d`}
                    </td>
                    <td className="py-2.5 pr-3 text-right tabular-nums">{fmtUnits(l.qty)}</td>
                    <td className="py-2.5 pr-3 text-right tabular-nums">{fmtUnits(l.passed_qty)}</td>
                    <td className="py-2.5 pr-3 text-right tabular-nums">{fmtUnits(l.waiting_iqc_qty)}</td>
                    <td className="py-2.5 text-right font-semibold tabular-nums">
                      {(l.p_usable_within_14d * 100).toFixed(1)}%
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
