import { useEffect, useState } from "react";
import { api } from "../api/client";
import type { DashboardResponse, PlanLineDetail } from "../types/api";
import { fmtInr, fmtPct, fmtUnits } from "../utils/format";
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
  const [detail, setDetail] = useState<any>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selectedLine, setSelectedLine] = useState<PlanLineDetail | null>(null);

  useEffect(() => {
    setSelectedLine(null);
    if (node.level === "month") {
      setDetail(null);
      return;
    }
    setLoading(true);
    setError(null);
    const load = async () => {
      try {
        if (node.level === "day") {
          setDetail(await api.getDayDetail(asOf, month, node.day));
        } else if (node.level === "order") {
          setDetail(await api.getOrderDetail(asOf, month, node.soId));
        } else if (node.level === "product") {
          setDetail(await api.getProductDetail(asOf, month, node.fgCode));
        } else if (node.level === "material") {
          setDetail(await api.getMaterialDetail(asOf, month, node.rmCode));
        } else if (node.level === "po") {
          setDetail(await api.getPoDetail(asOf, month, node.poId));
        }
      } catch (e: any) {
        setError(e.message || "Failed to load detail");
      } finally {
        setLoading(false);
      }
    };
    void load();
  }, [asOf, month, node]);

  return (
    <div className="space-y-5">
      {/* Interactive Breadcrumb */}
      <div className="flex flex-wrap items-center gap-2 rounded-xl border border-black/10 bg-white px-4 py-3 text-sm shadow-sm">
        <span className="text-xs font-semibold uppercase tracking-wider text-neutral-400 mr-1">
          Drill Path:
        </span>
        <button
          onClick={() => onNavigate({ level: "month" })}
          className={`font-semibold ${node.level === "month" ? "text-[#1A1A1A]" : "text-[#C45C26] hover:underline"}`}
        >
          Month ({month})
        </button>
        {node.level !== "month" && (
          <>
            <span className="text-neutral-400">›</span>
            <span className="font-semibold text-[#1A1A1A]">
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
            <span className="text-neutral-400">›</span>
            <span className="font-semibold text-[#1A1A1A]">
              Parts ({selectedLine.fg_code} on {selectedLine.build_date})
            </span>
          </>
        )}
      </div>

      {loading && (
        <div className="rounded-xl border border-black/10 bg-white p-8 text-center text-sm text-neutral-500">
          Loading {node.level} breakdown as of {asOf}...
        </div>
      )}

      {error && (
        <div className="rounded-xl border border-red-300 bg-red-50 p-4 text-sm text-red-900">
          {error}
        </div>
      )}

      {/* MONTH LEVEL */}
      {node.level === "month" && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <div className="rounded-2xl border border-black/10 bg-white p-5 shadow-sm">
            <h3 className="text-lg font-semibold">Pick a Build Day</h3>
            <div className="mt-3 max-h-96 overflow-y-auto divide-y divide-black/5">
              {dashboard.days.map((d) => (
                <button
                  key={d.build_date}
                  onClick={() => onNavigate({ level: "day", day: d.build_date })}
                  className="flex w-full items-center justify-between py-2.5 px-2 text-left hover:bg-[#F7F7F5] rounded"
                >
                  <div>
                    <div className="font-mono text-sm font-semibold text-[#C45C26]">{d.build_date}</div>
                    <div className="text-xs text-neutral-600">{d.why_sentence}</div>
                  </div>
                  <div className="text-right tabular-nums ml-3 shrink-0">
                    <div className="text-sm font-semibold">{fmtPct(d.metrics.expected_pct)}</div>
                    <div className="text-xs text-neutral-500">{fmtUnits(d.metrics.planned_units)} u</div>
                  </div>
                </button>
              ))}
            </div>
          </div>

          <div className="rounded-2xl border border-black/10 bg-white p-5 shadow-sm">
            <h3 className="text-lg font-semibold">Pick a Sales Order</h3>
            <div className="mt-3 max-h-96 overflow-y-auto divide-y divide-black/5">
              {dashboard.orders.map((o) => (
                <button
                  key={o.so_id}
                  onClick={() => onNavigate({ level: "order", soId: o.so_id })}
                  className="flex w-full items-center justify-between py-2.5 px-2 text-left hover:bg-[#F7F7F5] rounded"
                >
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-sm font-semibold text-[#C45C26]">{o.so_id}</span>
                      <span className="text-xs font-medium text-neutral-700">{o.customer_name}</span>
                      <StatusBadge pct={o.metrics.expected_pct} blocker={o.primary_blocker} />
                    </div>
                    <div className="mt-0.5 text-xs text-neutral-600">{o.why_sentence}</div>
                  </div>
                  <div className="text-right tabular-nums ml-3 shrink-0">
                    <div className="text-sm font-semibold">{fmtPct(o.metrics.expected_pct)}</div>
                    <div className="text-xs text-neutral-500">{fmtInr(o.metrics.value_at_risk_inr)} risk</div>
                  </div>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* DAY / ORDER / PRODUCT PLAN LINES + PARTS */}
      {!loading && detail && (node.level === "day" || node.level === "order" || node.level === "product") && (
        <div className="space-y-5">
          {(() => {
            const lines: PlanLineDetail[] =
              node.level === "day" ? detail.days?.[0]?.lines ?? [] : detail.lines ?? [];
            const activeLine = selectedLine ?? lines.find((l) => !l.is_past) ?? lines[0] ?? null;

            return (
              <>
                <div className="rounded-2xl border border-black/10 bg-white p-5 shadow-sm">
                  <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                    <div>
                      <h3 className="text-lg font-semibold">
                        {node.level === "day" && `Build Schedule for ${node.day}`}
                        {node.level === "order" && `${detail.so_id} · ${detail.customer_name} (Due ${detail.due_date})`}
                        {node.level === "product" && `${detail.fg_code} · ${detail.fg_name}`}
                      </h3>
                      <p className="text-xs text-neutral-600">
                        {node.level === "day" ? detail.days?.[0]?.why_sentence : detail.why_sentence}
                      </p>
                    </div>
                  </div>

                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-sm">
                      <thead className="border-b border-black/10 text-xs uppercase text-neutral-500">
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
                      <tbody className="divide-y divide-black/5">
                        {lines.map((l) => (
                          <tr
                            key={l.plan_line_id}
                            onClick={() => setSelectedLine(l)}
                            className={`cursor-pointer hover:bg-[#F7F7F5] ${
                              activeLine?.plan_line_id === l.plan_line_id ? "bg-[#F2DBCC]/35" : ""
                            }`}
                          >
                            <td className="py-2 pr-3 font-mono text-xs">{l.build_date}</td>
                            <td className="py-2 pr-3">
                              <button
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onNavigate({ level: "order", soId: l.so_id });
                                }}
                                className="font-mono font-semibold text-[#C45C26] hover:underline"
                              >
                                {l.so_id}
                              </button>
                            </td>
                            <td className="py-2 pr-3">
                              <button
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onNavigate({ level: "product", fgCode: l.fg_code });
                                }}
                                className="font-mono font-semibold text-[#1A1A1A] hover:underline"
                              >
                                {l.fg_code}
                              </button>
                            </td>
                            <td className="py-2 pr-3 text-right tabular-nums">{fmtUnits(l.planned_qty)}</td>
                            <td className="py-2 pr-3 text-right tabular-nums">{fmtUnits(l.can_build_today_units)}</td>
                            <td className="py-2 pr-3 text-right font-semibold tabular-nums">
                              {fmtUnits(l.expected_units)}
                            </td>
                            <td className="py-2 pr-3">
                              <StatusBadge
                                pct={(l.expected_units / Math.max(1, l.planned_qty)) * 100}
                                blocker={l.primary_blocker}
                              />
                            </td>
                            <td className="py-2 text-xs text-neutral-600">{l.why_sentence}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>

                {/* Parts Breakdown for selected line */}
                {activeLine && !activeLine.is_past && (
                  <div className="rounded-2xl border border-black/10 bg-white p-5 shadow-sm">
                    <h4 className="text-base font-semibold">
                      BOM Parts for {activeLine.so_id} · {activeLine.fg_code} ({activeLine.build_date})
                    </h4>
                    <p className="text-xs text-neutral-500 mb-3">
                      Click any Part to inspect warehouse/PO coverage, or click a PO badge to view supplier delivery history.
                    </p>
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-sm">
                        <thead className="border-b border-black/10 text-xs uppercase text-neutral-500">
                          <tr>
                            <th className="py-2 pr-3">Part</th>
                            <th className="py-2 pr-3 text-right">Needed</th>
                            <th className="py-2 pr-3 text-right">Stock Now</th>
                            <th className="py-2 pr-3 text-right">In IQC</th>
                            <th className="py-2 pr-3 text-right">Incoming Exp.</th>
                            <th className="py-2 pr-3">Stage</th>
                            <th className="py-2 pr-3">Owner</th>
                            <th className="py-2 pr-3">Open POs</th>
                            <th className="py-2">Why</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-black/5">
                          {activeLine.parts.map((p) => (
                            <tr
                              key={p.rm_code}
                              className={p.limiting_factor ? "bg-red-50/60" : ""}
                            >
                              <td className="py-2 pr-3">
                                <button
                                  onClick={() => onNavigate({ level: "material", rmCode: p.rm_code })}
                                  className="font-mono font-semibold text-[#C45C26] hover:underline text-left"
                                >
                                  {p.rm_code}
                                </button>
                                <div className="text-xs text-neutral-600">{p.rm_name}</div>
                              </td>
                              <td className="py-2 pr-3 text-right tabular-nums">{fmtUnits(p.required_qty)}</td>
                              <td className="py-2 pr-3 text-right tabular-nums">{fmtUnits(p.usable_now)}</td>
                              <td className="py-2 pr-3 text-right tabular-nums">{fmtUnits(p.in_iqc_qty)}</td>
                              <td className="py-2 pr-3 text-right tabular-nums">{p.incoming_expected.toFixed(1)}</td>
                              <td className="py-2 pr-3 text-xs font-semibold">
                                {p.limiting_factor ? `BOTTLENECK · ${p.stage}` : p.stage}
                              </td>
                              <td className="py-2 pr-3 text-xs">{p.owner}</td>
                              <td className="py-2 pr-3">
                                <div className="flex flex-wrap gap-1">
                                  {p.po_links.map((lk) => (
                                    <button
                                      key={lk.po_line_id}
                                      onClick={() => onNavigate({ level: "po", poId: lk.po_id })}
                                      className="rounded bg-[#1A1A1A] px-2 py-0.5 font-mono text-xs text-white hover:bg-[#C45C26]"
                                    >
                                      {lk.po_id}
                                    </button>
                                  ))}
                                </div>
                              </td>
                              <td className="py-2 text-xs text-neutral-600 max-w-xs">{p.reason}</td>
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
      {!loading && detail && node.level === "material" && (
        <div className="space-y-5">
          <div className="rounded-2xl border border-black/10 bg-white p-5 shadow-sm">
            <h3 className="text-lg font-semibold">
              {detail.rm_code} · {detail.rm_name} ({detail.uom})
            </h3>
            <div className="mt-3 grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div className="rounded-xl bg-[#F7F7F5] p-3">
                <div className="text-xs text-neutral-500">Snapshot Date</div>
                <div className="text-base font-semibold">{detail.snapshot_date ?? "Unknown (no snapshot)"}</div>
              </div>
              <div className="rounded-xl bg-[#F7F7F5] p-3">
                <div className="text-xs text-neutral-500">Free Stock</div>
                <div className="text-base font-semibold tabular-nums">{fmtUnits(detail.free_stock)}</div>
              </div>
              <div className="rounded-xl bg-[#F7F7F5] p-3">
                <div className="text-xs text-neutral-500">Reserved Stock Lots</div>
                <div className="text-base font-semibold tabular-nums">
                  {detail.reserved_stock.length} order(s)
                </div>
              </div>
            </div>
          </div>

          <div className="rounded-2xl border border-black/10 bg-white p-5 shadow-sm">
            <h4 className="text-base font-semibold mb-3">Purchase Orders for {detail.rm_code}</h4>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-black/10 text-xs uppercase text-neutral-500">
                  <tr>
                    <th className="py-2 pr-3">PO</th>
                    <th className="py-2 pr-3">Vendor</th>
                    <th className="py-2 pr-3">Order</th>
                    <th className="py-2 pr-3">Promised</th>
                    <th className="py-2 pr-3 text-right">Ordered</th>
                    <th className="py-2 pr-3 text-right">Passed</th>
                    <th className="py-2 pr-3 text-right">Waiting IQC</th>
                    <th className="py-2">Approved</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-black/5">
                  {detail.po_lines.map((pl: any) => (
                    <tr key={pl.po_line_id} className="hover:bg-[#F7F7F5]">
                      <td className="py-2 pr-3">
                        <button
                          onClick={() => onNavigate({ level: "po", poId: pl.po_id })}
                          className="font-mono font-semibold text-[#C45C26] hover:underline"
                        >
                          {pl.po_id}
                        </button>
                      </td>
                      <td className="py-2 pr-3">{pl.vendor_name}</td>
                      <td className="py-2 pr-3 font-mono text-xs">{pl.so_id ?? "Free"}</td>
                      <td className="py-2 pr-3 tabular-nums">{pl.promised_date}</td>
                      <td className="py-2 pr-3 text-right tabular-nums">{fmtUnits(pl.ordered_qty)}</td>
                      <td className="py-2 pr-3 text-right tabular-nums">{fmtUnits(pl.passed_qty)}</td>
                      <td className="py-2 pr-3 text-right tabular-nums">{fmtUnits(pl.waiting_iqc_qty)}</td>
                      <td className="py-2 text-xs">{pl.approved_at ? "Approved" : "Awaiting approval"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* PO & SUPPLIER LEVEL */}
      {!loading && detail && node.level === "po" && (
        <div className="space-y-5">
          <div className="rounded-2xl border border-black/10 bg-white p-5 shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-lg font-semibold">
                  {detail.po_id} · {detail.vendor.name} ({detail.vendor.lane})
                </h3>
                <p className="text-xs text-neutral-600">
                  Buyer: <strong>{detail.buyer}</strong> · Created: {detail.created_at} ·{" "}
                  {detail.approved_at ? `Approved: ${detail.approved_at}` : "NOT APPROVED (Draft)"} · Billing:{" "}
                  {detail.currency}
                </p>
              </div>
              <div className="rounded-xl bg-[#F7F7F5] px-4 py-2 text-right text-xs">
                <div>Vendor median delay: <strong>{detail.vendor.median_delay_days ?? "Unknown"}d</strong></div>
                <div>Shrunk QC pass rate: <strong>{detail.vendor.shrunk_pass_rate_pct ?? "Unknown"}%</strong></div>
              </div>
            </div>

            <div className="mt-4 overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-black/10 text-xs uppercase text-neutral-500">
                  <tr>
                    <th className="py-2 pr-3">Line</th>
                    <th className="py-2 pr-3">Part</th>
                    <th className="py-2 pr-3">Promised</th>
                    <th className="py-2 pr-3 text-right">Days Past Promise</th>
                    <th className="py-2 pr-3 text-right">Ordered</th>
                    <th className="py-2 pr-3 text-right">Passed</th>
                    <th className="py-2 pr-3 text-right">Waiting IQC</th>
                    <th className="py-2 text-right">14d Usable Prob.</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-black/5">
                  {detail.lines.map((l: any) => (
                    <tr key={l.po_line_id}>
                      <td className="py-2 pr-3 font-mono text-xs">{l.po_line_id}</td>
                      <td className="py-2 pr-3">
                        <button
                          onClick={() => onNavigate({ level: "material", rmCode: l.rm_code })}
                          className="font-mono font-semibold text-[#C45C26] hover:underline"
                        >
                          {l.rm_code}
                        </button>
                        <div className="text-xs text-neutral-600">{l.rm_name}</div>
                      </td>
                      <td className="py-2 pr-3 tabular-nums">{l.promised_date}</td>
                      <td className="py-2 pr-3 text-right tabular-nums">
                        {l.days_past_promise > 0 ? `+${l.days_past_promise}d late` : `${l.days_past_promise}d`}
                      </td>
                      <td className="py-2 pr-3 text-right tabular-nums">{fmtUnits(l.qty)}</td>
                      <td className="py-2 pr-3 text-right tabular-nums">{fmtUnits(l.passed_qty)}</td>
                      <td className="py-2 pr-3 text-right tabular-nums">{fmtUnits(l.waiting_iqc_qty)}</td>
                      <td className="py-2 text-right font-semibold tabular-nums">
                        {(l.p_usable_within_14d * 100).toFixed(1)}%
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
