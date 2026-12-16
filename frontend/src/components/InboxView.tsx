import { useEffect, useMemo, useState } from "react";
import { api } from "../api/client";
import type { InboxItem, InboxResponse } from "../types/api";
import { fmtInr, fmtUnits } from "../utils/format";

interface Props {
  asOf: string;
  onInspectOrder: (soId: string) => void;
  onInspectPo: (poId: string) => void;
}

export function InboxView({ asOf, onInspectOrder, onInspectPo }: Props) {
  const [data, setData] = useState<InboxResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [preset, setPreset] = useState<"ceo" | "buyer" | "all">("ceo");
  const [buyerOwner, setBuyerOwner] = useState("Kavya Nair");
  const [severity, setSeverity] = useState("");
  const [stage, setStage] = useState("");
  const [owner, setOwner] = useState("");
  const [vendor, setVendor] = useState("");
  const [customer, setCustomer] = useState("");
  const [search, setSearch] = useState("");
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [selected, setSelected] = useState<InboxItem | null>(null);

  useEffect(() => {
    setLoading(true);
    const params: Record<string, string> = {};
    if (severity) params.severity = severity;
    if (stage) params.stage = stage;
    if (preset === "buyer") {
      params.owner = buyerOwner;
    } else if (owner) {
      params.owner = owner;
    }
    if (vendor) params.vendor = vendor;
    if (customer) params.customer = customer;
    if (search.trim()) params.q = search.trim();

    api
      .getInbox(asOf, params)
      .then((res) => {
        setData(res);
        // Auto-expand first customer & order for immediate readability
        const nextExp: Record<string, boolean> = {};
        if (res.items.length > 0) {
          const c0 = res.items[0].customer;
          const s0 = res.items[0].so_id;
          nextExp[`C:${c0}`] = true;
          nextExp[`S:${c0}:${s0}`] = true;
        }
        setExpanded(nextExp);
      })
      .finally(() => setLoading(false));
  }, [asOf, preset, buyerOwner, severity, stage, owner, vendor, customer, search]);

  // Group into Customer -> SO -> FG -> RM items
  const tree = useMemo(() => {
    if (!data) return [];
    const byCust = new Map<
      string,
      {
        customer: string;
        risk: number;
        count: number;
        orders: Map<
          string,
          {
            so_id: string;
            so_due_date: string;
            so_value: number;
            risk: number;
            count: number;
            fgs: Map<
              string,
              {
                fg_code: string;
                fg_name: string;
                build_date: string;
                planned_qty: number;
                risk: number | null;
                items: InboxItem[];
              }
            >;
          }
        >;
      }
    >();

    for (const item of data.items) {
      if (!byCust.has(item.customer)) {
        byCust.set(item.customer, { customer: item.customer, risk: 0, count: 0, orders: new Map() });
      }
      const cg = byCust.get(item.customer)!;
      cg.count += 1;
      cg.risk += item.value_at_risk ?? 0;

      if (!cg.orders.has(item.so_id)) {
        cg.orders.set(item.so_id, {
          so_id: item.so_id,
          so_due_date: item.so_due_date,
          so_value: item.so_value,
          risk: 0,
          count: 0,
          fgs: new Map(),
        });
      }
      const og = cg.orders.get(item.so_id)!;
      og.count += 1;
      og.risk += item.value_at_risk ?? 0;

      const fgKey = `${item.fg_code}:${item.build_date}`;
      if (!og.fgs.has(fgKey)) {
        og.fgs.set(fgKey, {
          fg_code: item.fg_code,
          fg_name: item.fg_name,
          build_date: item.build_date,
          planned_qty: item.planned_qty,
          risk: item.value_at_risk,
          items: [],
        });
      }
      og.fgs.get(fgKey)!.items.push(item);
    }

    return Array.from(byCust.values()).sort((a, b) => b.risk - a.risk);
  }, [data]);

  const toggle = (key: string) => setExpanded((prev) => ({ ...prev, [key]: !prev[key] }));

  const expandAll = (open: boolean) => {
    const next: Record<string, boolean> = {};
    for (const c of tree) {
      next[`C:${c.customer}`] = open;
      for (const o of c.orders.values()) {
        next[`S:${c.customer}:${o.so_id}`] = open;
        for (const [fk] of o.fgs) {
          next[`F:${c.customer}:${o.so_id}:${fk}`] = open;
        }
      }
    }
    setExpanded(next);
  };

  const exportCsv = () => {
    if (!data) return;
    const cols = [
      "customer",
      "so_id",
      "so_due_date",
      "fg_code",
      "build_date",
      "planned_qty",
      "value_at_risk",
      "rm_code",
      "rm_name",
      "qty_needed",
      "qty_usable",
      "stage",
      "owner",
      "days_in_stage",
      "severity",
      "vendor",
      "po_id",
      "root_cause",
    ];
    const lines = [cols.join(",")];
    for (const r of data.items) {
      lines.push(
        cols
          .map((c) => {
            const v = (r as any)[c];
            const s = v === null || v === undefined ? "" : String(v);
            return s.includes(",") ? `"${s.replace(/"/g, '""')}"` : s;
          })
          .join(",")
      );
    }
    const blob = new Blob([lines.join("\n")], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `destila_inbox_${asOf}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  if (loading && !data) {
    return (
      <div className="rounded-xl border border-black/10 bg-white p-8 text-center text-sm text-neutral-500">
        Loading Value Chain Inbox (518 problems) and reconciling against score engine...
      </div>
    );
  }
  if (!data) return null;

  const sevCls = (s: string) =>
    s === "Critical"
      ? "bg-red-100 text-red-900 border-red-300"
      : s === "Warning"
      ? "bg-amber-100 text-amber-900 border-amber-300"
      : "bg-slate-100 text-slate-800 border-slate-300";

  return (
    <div className="space-y-5">
      {/* Presets + Header */}
      <div className="rounded-2xl border border-black/10 bg-white p-5 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <span className="text-xs font-bold uppercase tracking-wider text-[#C45C26]">
              Value Chain Inbox · {data.total_filtered} of {data.total_unfiltered} problems
            </span>
            <h2 className="text-xl font-semibold">
              Customer › Sales Order › Product › Raw Material › Stage
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={() => {
                setPreset("ceo");
                setOwner("");
              }}
              className={`rounded-lg px-3.5 py-2 text-xs font-semibold transition ${
                preset === "ceo" ? "bg-[#1A1A1A] text-white" : "bg-[#F0F0F0] text-neutral-700"
              }`}
            >
              CEO View (Value at Risk)
            </button>
            <button
              onClick={() => setPreset("buyer")}
              className={`rounded-lg px-3.5 py-2 text-xs font-semibold transition ${
                preset === "buyer" ? "bg-[#C45C26] text-white" : "bg-[#F0F0F0] text-neutral-700"
              }`}
            >
              My Work (Buyer Queue)
            </button>
            <button
              onClick={() => {
                setPreset("all");
                setOwner("");
              }}
              className={`rounded-lg px-3.5 py-2 text-xs font-semibold transition ${
                preset === "all" ? "bg-[#1A1A1A] text-white" : "bg-[#F0F0F0] text-neutral-700"
              }`}
            >
              All Filters
            </button>
            <button
              onClick={exportCsv}
              className="rounded-lg border border-black/15 bg-white px-3 py-2 text-xs font-semibold hover:bg-neutral-100"
            >
              Export CSV
            </button>
          </div>
        </div>

        {/* CEO Summary Strip or Buyer Selector */}
        {preset === "ceo" && (
          <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2">
            <div className="rounded-xl bg-[#F7F7F5] p-3.5">
              <div className="text-xs font-bold uppercase text-neutral-500 mb-2">
                Value at Risk by Customer
              </div>
              <div className="space-y-1.5 text-sm">
                {Object.entries(data.value_at_risk_by_customer)
                  .sort((a, b) => b[1] - a[1])
                  .map(([cust, val]) => (
                    <button
                      key={cust}
                      onClick={() => setCustomer(customer === cust ? "" : cust)}
                      className={`flex w-full justify-between rounded px-2 py-1 hover:bg-white ${
                        customer === cust ? "bg-white ring-1 ring-[#C45C26]" : ""
                      }`}
                    >
                      <span className="font-medium">{cust}</span>
                      <span className="font-semibold tabular-nums text-[#C45C26]">{fmtInr(val)}</span>
                    </button>
                  ))}
              </div>
            </div>

            <div className="rounded-xl bg-[#F7F7F5] p-3.5">
              <div className="text-xs font-bold uppercase text-neutral-500 mb-2">
                Problem Count & Value at Risk by Owner
              </div>
              <div className="space-y-1.5 text-sm">
                {Object.entries(data.counts_by_owner)
                  .sort((a, b) => b[1] - a[1])
                  .map(([ow, cnt]) => (
                    <button
                      key={ow}
                      onClick={() => setOwner(owner === ow ? "" : ow)}
                      className={`flex w-full justify-between rounded px-2 py-1 hover:bg-white ${
                        owner === ow ? "bg-white ring-1 ring-[#C45C26]" : ""
                      }`}
                    >
                      <span className="font-medium">
                        {ow} <span className="text-xs text-neutral-500">({cnt})</span>
                      </span>
                      <span className="font-semibold tabular-nums">
                        {fmtInr(data.value_at_risk_by_owner[ow] ?? 0)}
                      </span>
                    </button>
                  ))}
              </div>
            </div>
          </div>
        )}

        {preset === "buyer" && (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#C45C26]/30 bg-[#F2DBCC]/40 p-3.5">
            <div className="flex items-center gap-3">
              <span className="text-sm font-semibold text-[#5a2a10]">Acting as Owner / Buyer:</span>
              <select
                value={buyerOwner}
                onChange={(e) => setBuyerOwner(e.target.value)}
                className="rounded-lg border border-black/15 bg-white px-3 py-1.5 text-sm font-semibold"
              >
                {data.facets.owners.map((o) => (
                  <option key={o} value={o}>
                    {o}
                  </option>
                ))}
              </select>
            </div>
            <div className="text-xs text-[#5a2a10]">
              Showing <strong>{data.total_filtered}</strong> open items for <strong>{buyerOwner}</strong> ·{" "}
              <strong>{data.counts_by_severity["Critical"] ?? 0} Critical</strong> · Call suppliers on Critical items first.
            </div>
          </div>
        )}

        {/* Stage Chips */}
        <div className="mt-4 flex flex-wrap gap-2">
          <button
            onClick={() => setStage("")}
            className={`rounded-full px-3 py-1 text-xs font-semibold ${
              stage === "" ? "bg-[#1A1A1A] text-white" : "bg-[#F0F0F0] text-neutral-700"
            }`}
          >
            All Stages ({data.total_filtered})
          </button>
          {Object.entries(data.counts_by_stage).map(([st, cnt]) => (
            <button
              key={st}
              onClick={() => setStage(stage === st ? "" : st)}
              className={`rounded-full px-3 py-1 text-xs font-semibold ${
                stage === st ? "bg-[#C45C26] text-white" : "bg-[#F0F0F0] text-neutral-700 hover:bg-neutral-200"
              }`}
            >
              {st} ({cnt})
            </button>
          ))}
        </div>

        {/* Filters & Search */}
        <div className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-6">
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search SO, FG, RM, PO, vendor..."
            className="rounded-lg border border-black/15 px-3 py-1.5 text-sm lg:col-span-2"
          />
          <select
            value={severity}
            onChange={(e) => setSeverity(e.target.value)}
            className="rounded-lg border border-black/15 bg-white px-2.5 py-1.5 text-sm"
          >
            <option value="">All severities</option>
            {data.facets.severities.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
          <select
            value={customer}
            onChange={(e) => setCustomer(e.target.value)}
            className="rounded-lg border border-black/15 bg-white px-2.5 py-1.5 text-sm"
          >
            <option value="">All customers</option>
            {data.facets.customers.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
          <select
            value={vendor}
            onChange={(e) => setVendor(e.target.value)}
            className="rounded-lg border border-black/15 bg-white px-2.5 py-1.5 text-sm"
          >
            <option value="">All vendors</option>
            {data.facets.vendors.map((v) => (
              <option key={v} value={v}>
                {v}
              </option>
            ))}
          </select>
          <div className="flex gap-1.5">
            <button
              onClick={() => expandAll(true)}
              className="flex-1 rounded-lg border border-black/15 px-2 py-1.5 text-xs font-semibold hover:bg-neutral-100"
            >
              Expand All
            </button>
            <button
              onClick={() => expandAll(false)}
              className="flex-1 rounded-lg border border-black/15 px-2 py-1.5 text-xs font-semibold hover:bg-neutral-100"
            >
              Collapse
            </button>
          </div>
        </div>
      </div>

      {/* Engine vs Inbox Reconciliation */}
      <div className="rounded-xl border border-black/10 bg-white px-4 py-3 text-xs text-neutral-700 shadow-sm flex flex-wrap items-center justify-between gap-3">
        <div>
          <strong className="text-[#1A1A1A]">Inbox ↔ Engine Reconciliation:</strong>{" "}
          {data.reconciliation.explanation}
        </div>
        <div className="flex gap-3 font-mono font-semibold shrink-0">
          <span className="text-emerald-800">Matched: {data.reconciliation.matched_count}</span>
          <span className="text-amber-800">Inbox-only: {data.reconciliation.inbox_only_count}</span>
          <span className="text-[#C45C26]">Engine-only: {data.reconciliation.engine_only_count}</span>
        </div>
      </div>

      {/* Collapsible Tree + Detail Side Panel */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
        <div className="space-y-3 lg:col-span-2">
          {tree.map((cg) => {
            const cKey = `C:${cg.customer}`;
            const cOpen = !!expanded[cKey];
            return (
              <div key={cg.customer} className="rounded-xl border border-black/10 bg-white shadow-sm overflow-hidden">
                <button
                  onClick={() => toggle(cKey)}
                  className="flex w-full items-center justify-between bg-[#F7F7F5] px-4 py-3 text-left hover:bg-neutral-200/60"
                >
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-sm font-bold text-[#C45C26]">{cOpen ? "−" : "+"}</span>
                    <span className="font-semibold text-base">{cg.customer}</span>
                    <span className="rounded-full bg-white px-2 py-0.5 text-xs text-neutral-600">
                      {cg.count} issue(s)
                    </span>
                  </div>
                  <span className="text-sm font-bold tabular-nums text-[#C45C26]">{fmtInr(cg.risk)} risk</span>
                </button>

                {cOpen && (
                  <div className="divide-y divide-black/5 px-4 py-2">
                    {Array.from(cg.orders.values()).map((og) => {
                      const sKey = `S:${cg.customer}:${og.so_id}`;
                      const sOpen = !!expanded[sKey];
                      return (
                        <div key={og.so_id} className="py-2">
                          <div className="flex items-center justify-between">
                            <button
                              onClick={() => toggle(sKey)}
                              className="flex items-center gap-2 text-left text-sm"
                            >
                              <span className="font-mono font-bold text-neutral-500">{sOpen ? "▾" : "▸"}</span>
                              <span className="font-mono font-bold text-[#1A1A1A]">{og.so_id}</span>
                              <span className="text-xs text-neutral-500">
                                Due {og.so_due_date} · Order {fmtInr(og.so_value)}
                              </span>
                            </button>
                            <div className="flex items-center gap-3">
                              <button
                                onClick={() => onInspectOrder(og.so_id)}
                                className="text-xs font-semibold text-[#C45C26] hover:underline"
                              >
                                Engine view →
                              </button>
                              <span className="text-xs font-semibold tabular-nums">{fmtInr(og.risk)}</span>
                            </div>
                          </div>

                          {sOpen && (
                            <div className="mt-2 ml-5 space-y-2 border-l-2 border-black/10 pl-3">
                              {Array.from(og.fgs.entries()).map(([fgKey, fg]) => {
                                const fKey = `F:${cg.customer}:${og.so_id}:${fgKey}`;
                                const fOpen = expanded[fKey] ?? true;
                                return (
                                  <div key={fgKey}>
                                    <button
                                      onClick={() => toggle(fKey)}
                                      className="flex w-full items-center justify-between text-left text-xs font-semibold text-neutral-800 py-1"
                                    >
                                      <span>
                                        {fOpen ? "▾" : "▸"} {fg.fg_code} · {fg.fg_name} (Build {fg.build_date} ·{" "}
                                        {fmtUnits(fg.planned_qty)} u)
                                      </span>
                                      <span className="tabular-nums text-neutral-500">
                                        {fg.risk === null ? "Unknown Rs" : fmtInr(fg.risk)}
                                      </span>
                                    </button>
                                    {fOpen && (
                                      <div className="mt-1 space-y-1.5 pl-3">
                                        {fg.items.map((item) => (
                                          <button
                                            key={item.id}
                                            onClick={() => setSelected(item)}
                                            className={`flex w-full items-center justify-between rounded-lg border px-3 py-2 text-left text-xs transition ${
                                              selected?.id === item.id
                                                ? "border-[#C45C26] bg-[#F2DBCC]/35"
                                                : "border-black/10 bg-white hover:bg-[#F7F7F5]"
                                            }`}
                                          >
                                            <div>
                                              <div className="flex flex-wrap items-center gap-1.5">
                                                <span className={`rounded border px-1.5 py-0.5 font-semibold ${sevCls(item.severity)}`}>
                                                  {item.severity}
                                                </span>
                                                <span className="font-mono font-semibold">{item.rm_code}</span>
                                                <span>{item.rm_name}</span>
                                              </div>
                                              <div className="mt-0.5 text-neutral-600">
                                                Stage: <strong>{item.stage}</strong> · Owner: <strong>{item.owner}</strong> ·{" "}
                                                {item.days_in_stage}d stuck
                                              </div>
                                            </div>
                                            <div className="text-right tabular-nums shrink-0 ml-2">
                                              <div>
                                                Usable {fmtUnits(item.qty_usable)} / {fmtUnits(item.qty_needed)}
                                              </div>
                                              <div className="text-neutral-500">{item.po_id ?? "No PO"}</div>
                                            </div>
                                          </button>
                                        ))}
                                      </div>
                                    )}
                                  </div>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {/* Detail Side Panel */}
        <div className="rounded-2xl border border-black/10 bg-white p-5 shadow-sm h-fit sticky top-20">
          {selected ? (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <span className={`rounded border px-2 py-0.5 text-xs font-semibold ${sevCls(selected.severity)}`}>
                  {selected.severity}
                </span>
                <span className="font-mono text-xs text-neutral-500">{selected.so_id}</span>
              </div>
              <h3 className="text-lg font-semibold">
                {selected.rm_code} · {selected.rm_name}
              </h3>
              <div className="rounded-xl bg-[#F7F7F5] p-3 text-sm space-y-1">
                <div><strong>Customer:</strong> {selected.customer}</div>
                <div><strong>Finished Good:</strong> {selected.fg_code} ({selected.fg_name})</div>
                <div><strong>Build Date:</strong> {selected.build_date} · Due: {selected.so_due_date}</div>
                <div><strong>Needed vs Usable:</strong> {fmtUnits(selected.qty_needed)} vs {fmtUnits(selected.qty_usable)}</div>
                <div><strong>Value at Risk:</strong> {selected.value_at_risk === null ? "Unknown" : fmtInr(selected.value_at_risk)}</div>
                <div><strong>Stage:</strong> {selected.stage} ({selected.days_in_stage} days)</div>
                <div><strong>Owner:</strong> {selected.owner}</div>
                <div><strong>Vendor:</strong> {selected.vendor ?? "Not yet assigned"}</div>
                <div><strong>PO:</strong> {selected.po_id ?? "Not yet raised"}</div>
              </div>
              <div>
                <div className="text-xs font-bold uppercase text-neutral-500">Root Cause</div>
                <p className="mt-0.5 text-sm">{selected.root_cause}</p>
              </div>
              <div className="rounded-xl border border-[#C45C26]/40 bg-[#F2DBCC]/40 p-3">
                <div className="text-xs font-bold uppercase text-[#A84B1F]">Recommended Action</div>
                <p className="mt-1 text-sm font-medium text-[#5a2a10]">{selected.recommended_action}</p>
              </div>
              <div className="flex gap-2 pt-1">
                <button
                  onClick={() => onInspectOrder(selected.so_id)}
                  className="flex-1 rounded-lg bg-[#1A1A1A] px-3 py-2 text-xs font-semibold text-white"
                >
                  Open Order in Engine
                </button>
                {selected.po_id && (
                  <button
                    onClick={() => onInspectPo(selected.po_id!)}
                    className="flex-1 rounded-lg bg-[#C45C26] px-3 py-2 text-xs font-semibold text-white"
                  >
                    Open {selected.po_id}
                  </button>
                )}
              </div>
            </div>
          ) : (
            <div className="py-12 text-center text-sm text-neutral-500">
              Select any raw material row in the tree to view root cause, owner, and recommended action.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
