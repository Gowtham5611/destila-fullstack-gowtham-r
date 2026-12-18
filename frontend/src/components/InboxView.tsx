import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "../api/client";
import type { InboxItem, InboxResponse } from "../types/api";
import { downloadCsv, fmtInr, fmtUnits } from "../utils/format";
import { EmptyStateCard, ErrorRetryCard, SkeletonTable } from "./QueryState";

interface Props {
  asOf: string;
  onInspectOrder: (soId: string) => void;
  onInspectPo: (poId: string) => void;
}

const STAGE_ORDER = [
  "BOM not approved",
  "PO not raised",
  "PO awaiting approval",
  "PO raised (with supplier)",
  "Partly received",
  "In quality check",
  "Received short",
] as const;

export function InboxView({ asOf, onInspectOrder, onInspectPo }: Props) {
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
  const [showReconcileDetails, setShowReconcileDetails] = useState(false);

  const queryParams = useMemo(() => {
    const p: Record<string, string> = {};
    if (severity) p.severity = severity;
    if (stage) p.stage = stage;
    if (preset === "buyer") p.owner = buyerOwner;
    else if (owner) p.owner = owner;
    if (vendor) p.vendor = vendor;
    if (customer) p.customer = customer;
    if (search.trim()) p.q = search.trim();
    return p;
  }, [preset, buyerOwner, severity, stage, owner, vendor, customer, search]);

  const query = useQuery({
    queryKey: ["inbox", asOf, queryParams],
    queryFn: () => api.getInbox(asOf, queryParams),
  });

  const data: InboxResponse | undefined = query.data;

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

    const seenCustLines = new Set<string>();
    const seenOrderLines = new Set<string>();
    for (const item of data.items) {
      if (!byCust.has(item.customer)) {
        byCust.set(item.customer, { customer: item.customer, risk: 0, count: 0, orders: new Map() });
      }
      const cg = byCust.get(item.customer)!;
      cg.count += 1;
      const lineKey = `${item.so_id}|${item.fg_code}|${item.build_date}`;
      if (item.value_at_risk !== null && !seenCustLines.has(`${item.customer}|${lineKey}`)) {
        seenCustLines.add(`${item.customer}|${lineKey}`);
        cg.risk += item.value_at_risk;
      }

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
      if (item.value_at_risk !== null && !seenOrderLines.has(`${item.so_id}|${lineKey}`)) {
        seenOrderLines.add(`${item.so_id}|${lineKey}`);
        og.risk += item.value_at_risk;
      }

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
    downloadCsv(
      "destila_inbox_export_2026-12-15.csv",
      ["Customer", "Order", "Due Date", "Product", "Build Date", "Planned Qty", "Value at Risk", "Part", "Part Name", "Needed", "Usable", "Stage", "Owner", "Days in Stage", "Severity", "Vendor", "PO", "Root Cause"],
      data.items.map((r) => [
        r.customer,
        r.so_id,
        r.so_due_date,
        r.fg_code,
        r.build_date,
        r.planned_qty,
        r.value_at_risk,
        r.rm_code,
        r.rm_name,
        r.qty_needed,
        r.qty_usable,
        r.stage,
        r.owner,
        r.days_in_stage,
        r.severity,
        r.vendor,
        r.po_id,
        r.root_cause,
      ])
    );
  };

  const sevStyle = (s: string) =>
    s === "Critical"
      ? { color: "var(--danger)", backgroundColor: "var(--danger-bg)", borderColor: "var(--danger-border)" }
      : s === "Warning"
      ? { color: "var(--warn)", backgroundColor: "var(--warn-bg)", borderColor: "var(--warn-border)" }
      : { color: "var(--text-muted)", backgroundColor: "var(--bg-surface-2)", borderColor: "var(--border-hair)" };

  if (query.isLoading && !data) return <SkeletonTable rows={8} />;
  if (query.isError) return <ErrorRetryCard error={query.error} onRetry={() => void query.refetch()} />;
  if (!data) return null;

  const totalInboxRisk =
    data.unique_value_at_risk_inr ??
    Object.values(data.value_at_risk_by_customer).reduce((a, b) => a + b, 0);

  const renderDetailPanel = (item: InboxItem) => (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <span className="rounded-full border px-2.5 py-0.5 text-xs font-semibold" style={sevStyle(item.severity)}>
          {item.severity}
        </span>
        <span className="font-mono text-xs" style={{ color: "var(--text-muted)" }}>{item.so_id}</span>
      </div>
      <h3 className="text-lg font-semibold">
        {item.rm_code} · {item.rm_name}
      </h3>
      <div className="surface-subtle rounded-xl p-3 text-sm space-y-1">
        <div><strong>Customer:</strong> {item.customer}</div>
        <div><strong>Product:</strong> {item.fg_code} ({item.fg_name})</div>
        <div><strong>Build Date:</strong> {item.build_date} · Due: {item.so_due_date}</div>
        <div><strong>Needed vs Usable:</strong> {fmtUnits(item.qty_needed)} vs {fmtUnits(item.qty_usable)}</div>
        <div><strong>Value at Risk:</strong> {item.value_at_risk === null ? "Unknown" : fmtInr(item.value_at_risk)}</div>
        <div><strong>Stage:</strong> {item.stage} ({item.days_in_stage} days)</div>
        <div><strong>Owner:</strong> {item.owner}</div>
        <div><strong>Vendor:</strong> {item.vendor ?? "Not yet assigned"}</div>
        <div><strong>PO:</strong> {item.po_id ?? "Not yet raised"}</div>
      </div>
      <div>
        <div className="text-xs font-bold uppercase" style={{ color: "var(--text-muted)" }}>Root Cause</div>
        <p className="mt-0.5 text-sm">{item.root_cause}</p>
      </div>
      <div className="rounded-xl border p-3" style={{ backgroundColor: "var(--accent-soft)", borderColor: "var(--accent)", color: "var(--accent-soft-ink)" }}>
        <div className="text-xs font-bold uppercase">Recommended Action</div>
        <p className="mt-1 text-sm font-medium">{item.recommended_action}</p>
      </div>
      <div className="flex flex-wrap gap-2 pt-1">
        <button
          type="button"
          onClick={() => onInspectOrder(item.so_id)}
          className="focus-ring flex-1 min-h-[44px] rounded-xl px-3 py-2 text-xs font-semibold text-white"
          style={{ backgroundColor: "var(--bg-hero)" }}
        >
          Open Order
        </button>
        {item.po_id && (
          <button
            type="button"
            onClick={() => onInspectPo(item.po_id!)}
            className="focus-ring flex-1 min-h-[44px] rounded-xl px-3 py-2 text-xs font-semibold text-white"
            style={{ backgroundColor: "var(--accent)" }}
          >
            Open {item.po_id}
          </button>
        )}
      </div>
    </div>
  );

  return (
    <div className="space-y-5">
      {/* Header & Presets */}
      <div className="surface-card rounded-2xl p-5 shadow-sm space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-bold uppercase tracking-wider" style={{ color: "var(--accent-text)" }}>
                All open problems in the inbox · {data.total_filtered} of {data.total_unfiltered} rows
              </span>
              <span className="surface-subtle rounded-full border px-2.5 py-0.5 text-xs font-semibold" style={{ borderColor: "var(--border-hair)" }}>
                Export date: 15 Dec 2026
              </span>
            </div>
            <h1 className="mt-1 text-xl font-semibold">
              Customer › Sales Order › Product › Part › Stage ({fmtInr(totalInboxRisk)} deduplicated exposure across 99 plan lines)
            </h1>
            <p className="mt-1 text-xs" style={{ color: "var(--text-muted)" }}>
              Reconciliation: {fmtInr(totalInboxRisk)} unique Dec+Jan lines ({fmtInr(data.december_unique_value_at_risk_inr ?? null)} Dec + {fmtInr((totalInboxRisk ?? 0) - (data.december_unique_value_at_risk_inr ?? 0))} Jan) vs {fmtInr(data.raw_row_sum_inr ?? null)} naive sum across all {data.total_filtered} part alerts.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 no-print">
            <button
              type="button"
              onClick={() => {
                setPreset("ceo");
                setOwner("");
              }}
              className="focus-ring min-h-[44px] rounded-xl px-3.5 py-2 text-xs font-semibold"
              style={
                preset === "ceo"
                  ? { backgroundColor: "var(--bg-hero)", color: "var(--text-hero)" }
                  : { backgroundColor: "var(--bg-surface-2)", color: "var(--text-ink)" }
              }
            >
              CEO View
            </button>
            <button
              type="button"
              onClick={() => setPreset("buyer")}
              className="focus-ring min-h-[44px] rounded-xl px-3.5 py-2 text-xs font-semibold"
              style={
                preset === "buyer"
                  ? { backgroundColor: "var(--accent)", color: "#FFFFFF" }
                  : { backgroundColor: "var(--bg-surface-2)", color: "var(--text-ink)" }
              }
            >
              My Work (Buyer)
            </button>
            <button
              type="button"
              onClick={() => {
                setPreset("all");
                setOwner("");
              }}
              className="focus-ring min-h-[44px] rounded-xl px-3.5 py-2 text-xs font-semibold"
              style={
                preset === "all"
                  ? { backgroundColor: "var(--bg-hero)", color: "var(--text-hero)" }
                  : { backgroundColor: "var(--bg-surface-2)", color: "var(--text-ink)" }
              }
            >
              All Filters
            </button>
            <button
              type="button"
              onClick={exportCsv}
              className="focus-ring min-h-[44px] rounded-xl border px-3 py-2 text-xs font-semibold"
              style={{ borderColor: "var(--border-hair)" }}
            >
              Export CSV
            </button>
          </div>
        </div>

        {/* CEO Summary Strip */}
        {preset === "ceo" && (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div className="surface-subtle rounded-xl p-3.5">
              <div className="text-xs font-bold uppercase mb-2" style={{ color: "var(--text-muted)" }}>
                Inbox Value at Risk by Customer (deduplicated per order-product-date)
              </div>
              <div className="space-y-1 text-sm">
                {Object.entries(data.value_at_risk_by_customer)
                  .sort((a, b) => b[1] - a[1])
                  .map(([cust, val]) => (
                    <button
                      key={cust}
                      type="button"
                      onClick={() => setCustomer(customer === cust ? "" : cust)}
                      className="focus-ring flex w-full min-h-[36px] items-center justify-between rounded px-2 py-1"
                      style={customer === cust ? { outline: "1px solid var(--accent)" } : undefined}
                    >
                      <span className="font-medium">{cust}</span>
                      <span className="font-semibold tabular-nums" style={{ color: "var(--accent-text)" }}>
                        {fmtInr(val)}
                      </span>
                    </button>
                  ))}
              </div>
            </div>

            <div className="surface-subtle rounded-xl p-3.5">
              <div className="text-xs font-bold uppercase mb-2" style={{ color: "var(--text-muted)" }}>
                Problem Count &amp; Value at Risk by Owner
              </div>
              <div className="space-y-1 text-sm">
                {Object.entries(data.counts_by_owner)
                  .sort((a, b) => b[1] - a[1])
                  .map(([ow, cnt]) => (
                    <button
                      key={ow}
                      type="button"
                      onClick={() => setOwner(owner === ow ? "" : ow)}
                      className="focus-ring flex w-full min-h-[36px] items-center justify-between rounded px-2 py-1"
                      style={owner === ow ? { outline: "1px solid var(--accent)" } : undefined}
                    >
                      <span className="font-medium">
                        {ow} <span className="text-xs" style={{ color: "var(--text-muted)" }}>({cnt})</span>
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
          <div
            className="flex flex-wrap items-center justify-between gap-3 rounded-xl border p-3.5"
            style={{ backgroundColor: "var(--accent-soft)", borderColor: "var(--accent)", color: "var(--accent-soft-ink)" }}
          >
            <div className="flex items-center gap-3">
              <span className="text-sm font-semibold">Owner / Buyer:</span>
              <select
                aria-label="Select Buyer Owner"
                value={buyerOwner}
                onChange={(e) => setBuyerOwner(e.target.value)}
                className="focus-ring surface-card min-h-[40px] rounded-lg px-3 py-1.5 text-sm font-semibold"
              >
                {data.facets.owners.map((o) => (
                  <option key={o} value={o}>
                    {o}
                  </option>
                ))}
              </select>
            </div>
            <div className="text-xs">
              Showing <strong>{data.total_filtered}</strong> items for <strong>{buyerOwner}</strong> ·{" "}
              <strong>{data.counts_by_severity["Critical"] ?? 0} Critical</strong>
            </div>
          </div>
        )}

        {/* Stage Chips */}
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setStage("")}
            className="focus-ring min-h-[36px] rounded-full px-3 py-1 text-xs font-semibold"
            style={
              stage === ""
                ? { backgroundColor: "var(--bg-hero)", color: "var(--text-hero)" }
                : { backgroundColor: "var(--bg-surface-2)", color: "var(--text-ink)" }
            }
          >
            All Stages ({data.total_filtered})
          </button>
          {STAGE_ORDER.filter((st) => (data.counts_by_stage[st] ?? 0) > 0).map((st) => {
            const cnt = data.counts_by_stage[st] ?? 0;
            return (
              <button
                key={st}
                type="button"
                onClick={() => setStage(stage === st ? "" : st)}
                className="focus-ring min-h-[36px] rounded-full px-3 py-1 text-xs font-semibold"
                style={
                  stage === st
                    ? { backgroundColor: "var(--accent)", color: "#FFFFFF" }
                    : { backgroundColor: "var(--bg-surface-2)", color: "var(--text-ink)" }
                }
              >
                {st} ({cnt})
              </button>
            );
          })}
        </div>

        {/* Filters & Search */}
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-6">
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search SO, FG, RM, PO, vendor..."
            aria-label="Search inbox"
            className="focus-ring surface-subtle min-h-[44px] rounded-xl border px-3 py-1.5 text-sm lg:col-span-2"
            style={{ borderColor: "var(--border-hair)" }}
          />
          <select
            aria-label="Filter severity"
            value={severity}
            onChange={(e) => setSeverity(e.target.value)}
            className="focus-ring surface-subtle min-h-[44px] rounded-xl border px-2.5 py-1.5 text-sm"
            style={{ borderColor: "var(--border-hair)" }}
          >
            <option value="">All severities</option>
            {data.facets.severities.map((s) => (
              <option key={s} value={s}>{s}</option>
            ))}
          </select>
          <select
            aria-label="Filter customer"
            value={customer}
            onChange={(e) => setCustomer(e.target.value)}
            className="focus-ring surface-subtle min-h-[44px] rounded-xl border px-2.5 py-1.5 text-sm"
            style={{ borderColor: "var(--border-hair)" }}
          >
            <option value="">All customers</option>
            {data.facets.customers.map((c) => (
              <option key={c} value={c}>{c}</option>
            ))}
          </select>
          <select
            aria-label="Filter vendor"
            value={vendor}
            onChange={(e) => setVendor(e.target.value)}
            className="focus-ring surface-subtle min-h-[44px] rounded-xl border px-2.5 py-1.5 text-sm"
            style={{ borderColor: "var(--border-hair)" }}
          >
            <option value="">All vendors</option>
            {data.facets.vendors.map((v) => (
              <option key={v} value={v}>{v}</option>
            ))}
          </select>
          <div className="flex gap-1.5">
            <button
              type="button"
              onClick={() => expandAll(true)}
              className="focus-ring flex-1 min-h-[44px] rounded-xl border px-2 py-1.5 text-xs font-semibold"
              style={{ borderColor: "var(--border-hair)" }}
            >
              Expand All
            </button>
            <button
              type="button"
              onClick={() => expandAll(false)}
              className="focus-ring flex-1 min-h-[44px] rounded-xl border px-2 py-1.5 text-xs font-semibold"
              style={{ borderColor: "var(--border-hair)" }}
            >
              Collapse
            </button>
          </div>
        </div>
      </div>

      {/* Compact Expandable Reconciliation Pill */}
      <div className="surface-card rounded-xl px-4 py-2.5 text-xs shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-3 font-mono font-semibold">
            <span>Engine ↔ Inbox (as of 15 Dec):</span>
            <span style={{ color: "var(--ok)" }}>Matched: {data.reconciliation.matched_count}</span>
            <span style={{ color: "var(--warn)" }}>Inbox-only: {data.reconciliation.inbox_only_count}</span>
            <span style={{ color: "var(--accent-text)" }}>Engine-only: {data.reconciliation.engine_only_count}</span>
          </div>
          <button
            type="button"
            onClick={() => setShowReconcileDetails((s) => !s)}
            className="focus-ring font-semibold underline-offset-2 hover:underline min-h-[32px]"
            style={{ color: "var(--accent-text)" }}
          >
            {showReconcileDetails ? "Hide details" : "Why do they differ?"}
          </button>
        </div>
        {showReconcileDetails && (
          <p className="mt-2 pt-2 border-t text-xs" style={{ borderColor: "var(--border-hair)", color: "var(--text-muted)" }}>
            {data.reconciliation.explanation}
          </p>
        )}
      </div>

      {tree.length === 0 ? (
        <EmptyStateCard title="No inbox problems match these filters" body="Try clearing your search or stage filter." />
      ) : (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
          <div className="space-y-3 lg:col-span-2">
            {tree.map((cg) => {
              const cKey = `C:${cg.customer}`;
              const cOpen = !!expanded[cKey];
              return (
                <div key={cg.customer} className="surface-card rounded-xl overflow-hidden shadow-sm">
                  <button
                    type="button"
                    onClick={() => toggle(cKey)}
                    className="focus-ring surface-subtle flex w-full min-h-[48px] items-center justify-between px-4 py-3 text-left"
                  >
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-sm font-bold" style={{ color: "var(--accent-text)" }}>
                        {cOpen ? "−" : "+"}
                      </span>
                      <span className="font-semibold text-base">{cg.customer}</span>
                      <span className="surface-card rounded-full px-2 py-0.5 text-xs" style={{ color: "var(--text-muted)" }}>
                        {cg.count}
                      </span>
                    </div>
                    <span className="text-sm font-bold tabular-nums" style={{ color: "var(--accent-text)" }}>
                      {fmtInr(cg.risk)}
                    </span>
                  </button>

                  {cOpen && (
                    <div className="divide-y px-4 py-2" style={{ borderColor: "var(--border-hair)" }}>
                      {Array.from(cg.orders.values()).map((og) => {
                        const sKey = `S:${cg.customer}:${og.so_id}`;
                        const sOpen = !!expanded[sKey];
                        return (
                          <div key={og.so_id} className="py-2">
                            <div className="flex items-center justify-between gap-2">
                              <button
                                type="button"
                                onClick={() => toggle(sKey)}
                                className="focus-ring flex min-h-[40px] items-center gap-2 text-left text-sm"
                              >
                                <span className="font-mono font-bold" style={{ color: "var(--text-muted)" }}>
                                  {sOpen ? "▾" : "▸"}
                                </span>
                                <span className="font-mono font-bold">{og.so_id}</span>
                                <span className="text-xs" style={{ color: "var(--text-muted)" }}>
                                  Due {og.so_due_date}
                                </span>
                              </button>
                              <div className="flex items-center gap-3">
                                <button
                                  type="button"
                                  onClick={() => onInspectOrder(og.so_id)}
                                  className="focus-ring text-xs font-semibold hover:underline"
                                  style={{ color: "var(--accent-text)" }}
                                >
                                  Inspect →
                                </button>
                                <span className="text-xs font-semibold tabular-nums">{fmtInr(og.risk)}</span>
                              </div>
                            </div>

                            {sOpen && (
                              <div className="mt-2 ml-4 space-y-2 border-l-2 pl-3" style={{ borderColor: "var(--border-hair)" }}>
                                {Array.from(og.fgs.entries()).map(([fgKey, fg]) => {
                                  const fKey = `F:${cg.customer}:${og.so_id}:${fgKey}`;
                                  const fOpen = expanded[fKey] ?? true;
                                  return (
                                    <div key={fgKey}>
                                      <button
                                        type="button"
                                        onClick={() => toggle(fKey)}
                                        className="focus-ring flex w-full min-h-[36px] items-center justify-between text-left text-xs font-semibold py-1"
                                      >
                                        <span>
                                          {fOpen ? "▾" : "▸"} {fg.fg_code} · {fg.fg_name} ({fg.build_date} · {fmtUnits(fg.planned_qty)} u)
                                        </span>
                                        <span className="tabular-nums" style={{ color: "var(--text-muted)" }}>
                                          {fg.risk === null ? "Unknown Rs" : fmtInr(fg.risk)}
                                        </span>
                                      </button>
                                      {fOpen && (
                                        <div className="mt-1 space-y-1.5 pl-2">
                                          {fg.items.map((item) => (
                                            <button
                                              key={item.id}
                                              type="button"
                                              onClick={() => setSelected(item)}
                                              className="focus-ring flex w-full min-h-[48px] items-center justify-between rounded-lg border px-3 py-2 text-left text-xs transition"
                                              style={{
                                                borderColor: selected?.id === item.id ? "var(--accent)" : "var(--border-hair)",
                                                backgroundColor: selected?.id === item.id ? "var(--accent-soft)" : "var(--bg-surface)",
                                              }}
                                            >
                                              <div>
                                                <div className="flex flex-wrap items-center gap-1.5">
                                                  <span className="rounded-full border px-2 py-0.5 font-semibold" style={sevStyle(item.severity)}>
                                                    {item.severity}
                                                  </span>
                                                  <span className="font-mono font-semibold">{item.rm_code}</span>
                                                  <span>{item.rm_name}</span>
                                                </div>
                                                <div className="mt-0.5" style={{ color: "var(--text-muted)" }}>
                                                  {item.stage} · <strong>{item.owner}</strong> · {item.days_in_stage}d stuck
                                                </div>
                                              </div>
                                              <div className="text-right tabular-nums shrink-0 ml-2">
                                                <div>{fmtUnits(item.qty_usable)} / {fmtUnits(item.qty_needed)}</div>
                                                <div style={{ color: "var(--text-muted)" }}>{item.po_id ?? "No PO"}</div>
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

          {/* Desktop Sticky Side Panel */}
          <div className="hidden lg:block surface-card rounded-2xl p-5 shadow-sm h-fit sticky top-20">
            {selected ? (
              renderDetailPanel(selected)
            ) : (
              <div className="py-12 text-center text-sm" style={{ color: "var(--text-muted)" }}>
                Select any raw material row in the tree to view root cause, owner, and recommended action.
              </div>
            )}
          </div>
        </div>
      )}

      {/* Mobile Bottom Sheet for Selected Item */}
      {selected && (
        <div
          className="fixed inset-0 z-50 flex items-end bg-black/50 lg:hidden"
          onClick={() => setSelected(null)}
        >
          <div
            className="surface-card w-full max-h-[85vh] overflow-y-auto rounded-t-2xl p-5 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-3 flex items-center justify-between">
              <span className="text-xs font-bold uppercase" style={{ color: "var(--text-muted)" }}>
                Problem Detail
              </span>
              <button
                type="button"
                onClick={() => setSelected(null)}
                className="focus-ring min-h-[40px] rounded-lg px-3 py-1 text-sm font-semibold"
                style={{ color: "var(--accent-text)" }}
              >
                Close
              </button>
            </div>
            {renderDetailPanel(selected)}
          </div>
        </div>
      )}
    </div>
  );
}
