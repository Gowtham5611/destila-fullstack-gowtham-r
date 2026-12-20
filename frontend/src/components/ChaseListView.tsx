import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "../api/client";
import type { ChaseAction } from "../types/api";
import { downloadCsv, fmtInr, fmtPct, fmtUnits, plainActionType } from "../utils/format";
import { EmptyStateCard, ErrorRetryCard, SkeletonTable } from "./QueryState";

interface Props {
  asOf: string;
  month: string;
  expectedPct?: number;
  onSendToSim: (action: ChaseAction) => void;
  onInspectOrder: (soId: string) => void;
  onInspectPo: (poId: string) => void;
}

export function ChaseListView({ asOf, month, expectedPct, onSendToSim, onInspectOrder, onInspectPo }: Props) {
  const [ownerFilter, setOwnerFilter] = useState("");
  const [typeFilter, setTypeFilter] = useState("");
  const [showAll, setShowAll] = useState(false);
  const [showMinor, setShowMinor] = useState(false);
  const [groupMode, setGroupMode] = useState<"flat" | "vendor" | "part" | "callsheet">("flat");
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [openMsgId, setOpenMsgId] = useState<string | null>(null);
  const [highlightId, setHighlightId] = useState<string | null>(null);

  const jumpToAction = (actionId: string) => {
    setOwnerFilter("");
    setTypeFilter("");
    setGroupMode("flat");
    setShowMinor(true);
    setShowAll(true);
    setHighlightId(actionId);
    window.setTimeout(() => {
      const el = document.getElementById(`chase-row-${actionId}`);
      if (el) {
        el.scrollIntoView({ behavior: "smooth", block: "center" });
      }
    }, 80);
    window.setTimeout(() => setHighlightId((prev) => (prev === actionId ? null : prev)), 3000);
  };

  const copyMsg = (a: ChaseAction) => {
    const txt = a.call_message || `${a.title} — unlocks +${fmtUnits(a.units_unlocked)} units.`;
    if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(txt);
    }
    setCopiedId(a.action_id);
    window.setTimeout(() => setCopiedId((prev) => (prev === a.action_id ? null : prev)), 2000);
  };

  const query = useQuery({
    queryKey: ["actions", asOf, month],
    queryFn: () => api.getActions(asOf, month),
  });

  const actions: ChaseAction[] = useMemo(() => query.data?.actions || [], [query.data]);
  const sharedParts: Array<{
    key: string;
    label: string;
    orders_count: number;
    actions_count: number;
    units_unlocked: number;
    value_unlocked_inr: number | null;
    top_action_id: string;
    top_action_rank: number;
  }> = query.data?.shared_blockers?.parts || [];
  const sharedVendors: Array<{
    key: string;
    label: string;
    orders_count: number;
    actions_count: number;
    units_unlocked: number;
    value_unlocked_inr: number | null;
    top_action_id: string;
    top_action_rank: number;
  }> = query.data?.shared_blockers?.vendors || [];
  const owners = useMemo(() => Array.from(new Set(actions.map((a) => a.owner))).sort(), [actions]);
  const types = useMemo(() => Array.from(new Set(actions.map((a) => a.action_type))).sort(), [actions]);

  const filtered = useMemo(
    () =>
      actions.filter(
        (a) => (!ownerFilter || a.owner === ownerFilter) && (!typeFilter || a.action_type === typeFilter)
      ),
    [actions, ownerFilter, typeFilter]
  );

  const majorActions = useMemo(
    () => filtered.filter((a) => a.readiness_points_unlocked >= 0.1),
    [filtered]
  );
  const minorCount = filtered.length - majorActions.length;

  const visibleBase = showMinor ? filtered : majorActions;
  const visible = showAll ? visibleBase : visibleBase.slice(0, 15);

  const grouped = useMemo(() => {
    if (groupMode === "flat") return [];
    const map = new Map<string, { key: string; units: number; value: number; items: ChaseAction[] }>();
    for (const a of visibleBase) {
      const k =
        groupMode === "vendor"
          ? a.vendor_name || "No vendor assigned (BOM / PO not raised)"
          : a.rm_code
          ? `${a.rm_code} · ${a.rm_name || ""}`
          : a.target_key;
      if (!map.has(k)) map.set(k, { key: k, units: 0, value: 0, items: [] });
      const g = map.get(k)!;
      g.units += a.units_unlocked;
      g.value += a.value_unlocked_inr ?? 0;
      g.items.push(a);
    }
    return Array.from(map.values()).sort((a, b) => b.value - a.value || b.units - a.units);
  }, [groupMode, visibleBase]);

  const exportCsv = () => {
    downloadCsv(
      `destila_chase_list_${month}_asof_${asOf}.csv`,
      ["Rank", "Action", "Title", "Confidence", "Other Orders Affected", "Part", "PO", "Vendor", "Owner", "Days Stuck", "Units Unlocked", "Points", "INR Unlocked", "Why"],
      filtered.map((a) => [
        a.rank,
        plainActionType(a.action_type),
        a.title,
        a.confidence,
        Math.max(0, a.affected_orders_count - 1),
        a.rm_code,
        a.po_id,
        a.vendor_name,
        a.owner,
        a.days_stuck,
        a.units_unlocked,
        a.readiness_points_unlocked,
        a.value_unlocked_inr,
        a.why_ranked,
      ])
    );
  };

  if (query.isLoading) return <SkeletonTable rows={8} />;
  if (query.isError) return <ErrorRetryCard error={query.error} onRetry={() => void query.refetch()} />;

  return (
    <div className="space-y-4">
      <div className="surface-card rounded-2xl p-5 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="text-xl font-semibold">What to chase first ({month})</h1>
              {expectedPct !== undefined && (
                <span
                  data-testid="chase-expected-pct"
                  className="surface-subtle rounded-full px-3 py-0.5 text-sm font-semibold tabular-nums"
                >
                  Readiness: {fmtPct(expectedPct)}
                </span>
              )}
            </div>
            <p className="text-sm" style={{ color: "var(--text-muted)" }}>
              Best case if fixed on time: each action assumes its linked PO share arrives on time at the supplier&apos;s usual quality pass rate (same as &ldquo;Expedite PO&rdquo; in What-If). Ranked by unlocked INR &times; urgency &times; likelihood of recovery.
            </p>
            <details className="mt-1.5 text-xs" style={{ color: "var(--text-muted)" }}>
              <summary className="cursor-pointer font-semibold" style={{ color: "var(--accent-text)" }}>
                How is this calculated?
              </summary>
              <p className="mt-1 max-w-3xl">
                Clicking Simulate opens the exact same &ldquo;Expedite PO&rdquo; scenario in What-If so the units unlocked match. To see approval alone while supplier delay risk still applies, uncheck &ldquo;Expedite PO&rdquo; and check &ldquo;Approve draft PO only&rdquo; in What-If. (&ldquo;Mark PO arrived&rdquo; releases the entire remaining PO quantity into shared stock, which can exceed the chase list number.) Confidence (High / Medium / Low) is derived solely from the vendor&apos;s historical deliveries strictly before {asOf} and the action&apos;s recoverability weight (High: recoverability &ge; 0.85 with &ge; 5 historical deliveries, or internal BOM sign-off; Medium: recoverability &ge; 0.70 with &ge; 3 deliveries; Low: &lt; 3 historical deliveries or no PO raised yet).
              </p>
            </details>
          </div>
          <div className="flex flex-wrap items-center gap-2 no-print">
            <button
              type="button"
              onClick={exportCsv}
              className="focus-ring min-h-[40px] rounded-xl border px-3 py-1.5 text-xs font-semibold"
              style={{ borderColor: "var(--border-hair)" }}
            >
              Download CSV
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="focus-ring min-h-[40px] rounded-xl border px-3 py-1.5 text-xs font-semibold"
              style={{ borderColor: "var(--border-hair)" }}
            >
              Print / PDF
            </button>
          </div>
        </div>

        {/* Shared Blockers Panel (Top 5 Parts & Top 5 Vendors) */}
        {(sharedParts.length > 0 || sharedVendors.length > 0) && (
          <section
            aria-label="Shared blockers"
            data-testid="shared-blockers-panel"
            className="mt-4 grid grid-cols-1 gap-3 lg:grid-cols-2 no-print"
          >
            <div className="surface-subtle rounded-xl border p-4" style={{ borderColor: "var(--border-hair)" }}>
              <h2 className="text-sm font-bold uppercase tracking-wider" style={{ color: "var(--text-muted)" }}>
                Shared blockers · Top 5 parts holding back orders
              </h2>
              <div className="mt-2.5 divide-y" style={{ borderColor: "var(--border-hair)" }}>
                {sharedParts.map((sp) => (
                  <div key={sp.key} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                    <div className="min-w-0">
                      <div className="font-semibold truncate">{sp.label}</div>
                      <div className="text-xs tabular-nums" style={{ color: "var(--text-muted)" }}>
                        {sp.orders_count} order{sp.orders_count === 1 ? "" : "s"} · +{fmtUnits(sp.units_unlocked)} units · {fmtInr(sp.value_unlocked_inr)}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => jumpToAction(sp.top_action_id)}
                      className="focus-ring shrink-0 rounded-lg border px-2.5 py-1 text-xs font-semibold"
                      style={{ borderColor: "var(--accent)", color: "var(--accent-text)" }}
                    >
                      Action #{sp.top_action_rank} →
                    </button>
                  </div>
                ))}
              </div>
            </div>

            <div className="surface-subtle rounded-xl border p-4" style={{ borderColor: "var(--border-hair)" }}>
              <h2 className="text-sm font-bold uppercase tracking-wider" style={{ color: "var(--text-muted)" }}>
                Shared blockers · Top 5 vendors holding back orders
              </h2>
              <div className="mt-2.5 divide-y" style={{ borderColor: "var(--border-hair)" }}>
                {sharedVendors.map((sv) => (
                  <div key={sv.key} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                    <div className="min-w-0">
                      <div className="font-semibold truncate">{sv.label}</div>
                      <div className="text-xs tabular-nums" style={{ color: "var(--text-muted)" }}>
                        {sv.orders_count} order{sv.orders_count === 1 ? "" : "s"} · +{fmtUnits(sv.units_unlocked)} units · {fmtInr(sv.value_unlocked_inr)}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => jumpToAction(sv.top_action_id)}
                      className="focus-ring shrink-0 rounded-lg border px-2.5 py-1 text-xs font-semibold"
                      style={{ borderColor: "var(--accent)", color: "var(--accent-text)" }}
                    >
                      Action #{sv.top_action_rank} →
                    </button>
                  </div>
                ))}
              </div>
            </div>
          </section>
        )}

        {/* Controls */}
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <select
            aria-label="Filter by action type"
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value)}
            className="focus-ring surface-subtle min-h-[44px] rounded-xl border px-3 py-1.5 text-sm"
            style={{ borderColor: "var(--border-hair)" }}
          >
            <option value="">All action types</option>
            {types.map((t) => (
              <option key={t} value={t}>
                {plainActionType(t)}
              </option>
            ))}
          </select>
          <select
            aria-label="Filter by owner"
            value={ownerFilter}
            onChange={(e) => setOwnerFilter(e.target.value)}
            className="focus-ring surface-subtle min-h-[44px] rounded-xl border px-3 py-1.5 text-sm"
            style={{ borderColor: "var(--border-hair)" }}
          >
            <option value="">All owners</option>
            {owners.map((o) => (
              <option key={o} value={o}>
                {o}
              </option>
            ))}
          </select>

          <div className="flex flex-wrap rounded-xl border p-0.5" style={{ borderColor: "var(--border-hair)" }}>
            {(["flat", "vendor", "part", "callsheet"] as const).map((gm) => (
              <button
                key={gm}
                type="button"
                onClick={() => setGroupMode(gm)}
                className="focus-ring min-h-[40px] rounded-lg px-3 py-1 text-xs font-semibold"
                style={
                  groupMode === gm
                    ? { backgroundColor: "var(--bg-hero)", color: "var(--text-hero)" }
                    : { color: "var(--text-muted)" }
                }
              >
                {gm === "flat"
                  ? "Ranked list"
                  : gm === "callsheet"
                  ? "Buyer call sheet"
                  : `Group by ${gm}`}
              </button>
            ))}
          </div>

          {minorCount > 0 && (
            <button
              type="button"
              onClick={() => setShowMinor((v) => !v)}
              className="focus-ring min-h-[44px] rounded-xl border px-3 py-1.5 text-xs font-semibold"
              style={{ borderColor: "var(--border-hair)" }}
            >
              {showMinor ? `Hide ${minorCount} minor actions (< 0.1 pt)` : `Show ${minorCount} minor actions (< 0.1 pt)`}
            </button>
          )}
        </div>

        {visible.length === 0 ? (
          <div className="mt-4">
            <EmptyStateCard
              title="No matching chase actions"
              body="No actions match the selected owner or type filter, or all remaining builds are already covered."
            />
          </div>
        ) : groupMode === "callsheet" ? (
          <div className="mt-4 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm" style={{ color: "var(--text-muted)" }}>
                Printable buyer priority call sheet grouped by owner. Copy deterministic supplier messages below (no invented facts).
              </p>
              <button
                type="button"
                onClick={() => window.print()}
                className="focus-ring min-h-[40px] rounded-xl px-3.5 py-1.5 text-xs font-semibold text-white no-print"
                style={{ backgroundColor: "var(--accent)" }}
              >
                Print Buyer Call Sheet
              </button>
            </div>
            {owners
              .filter((o) => !ownerFilter || o === ownerFilter)
              .map((ow) => {
                const ownerItems = visibleBase.filter((a) => a.owner === ow);
                if (ownerItems.length === 0) return null;
                return (
                  <div key={ow} className="surface-subtle rounded-xl border p-4 space-y-3" style={{ borderColor: "var(--border-hair)" }}>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="text-base font-bold">
                        {ow}{" "}
                        <span className="text-xs font-normal" style={{ color: "var(--text-muted)" }}>
                          ({ownerItems[0].owner_role} · {ownerItems.length} priority action{ownerItems.length > 1 ? "s" : ""})
                        </span>
                      </div>
                      <div className="text-sm font-bold tabular-nums" style={{ color: "var(--accent-text)" }}>
                        +{fmtUnits(ownerItems.reduce((s, x) => s + x.units_unlocked, 0))} units
                      </div>
                    </div>
                    <div className="space-y-2.5">
                      {ownerItems.slice(0, 10).map((a, idx) => (
                        <div key={a.action_id} className="surface-card rounded-lg p-3 space-y-2">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div>
                              <span className="font-mono font-bold mr-2">#{idx + 1} (Global #{a.rank})</span>
                              <span className="font-semibold">{a.title}</span>
                              <div className="text-xs mt-0.5" style={{ color: "var(--text-muted)" }}>
                                {a.po_id ? `${a.po_id} · ` : ""}
                                {a.po_qty ? `Qty ${fmtUnits(a.po_qty)} · ` : ""}
                                {a.promised_date ? `Promised ${a.promised_date} (${a.days_past_promise ?? 0}d late) · ` : ""}
                                Unlocks +{fmtUnits(a.units_unlocked)} units ({fmtInr(a.value_unlocked_inr)})
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={() => copyMsg(a)}
                              className="focus-ring min-h-[36px] rounded-lg border px-3 py-1 text-xs font-semibold no-print"
                              style={{ borderColor: "var(--accent)", color: "var(--accent-text)" }}
                            >
                              {copiedId === a.action_id ? "Copied!" : "Copy Message"}
                            </button>
                          </div>
                          {a.call_message && (
                            <pre className="whitespace-pre-wrap rounded-lg p-2.5 text-xs font-sans" style={{ backgroundColor: "var(--bg-surface-2)" }}>
                              {a.call_message}
                            </pre>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })}
          </div>
        ) : groupMode !== "flat" ? (
          <div className="mt-4 space-y-3">
            {grouped.map((g) => (
              <div key={g.key} className="surface-subtle rounded-xl border p-4" style={{ borderColor: "var(--border-hair)" }}>
                <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                  <div className="font-semibold text-base">{g.key}</div>
                  <div className="text-sm font-bold tabular-nums" style={{ color: "var(--accent-text)" }}>
                    +{fmtUnits(g.units)} units · {fmtInr(g.value)} ({g.items.length} action{g.items.length > 1 ? "s" : ""})
                  </div>
                </div>
                <div className="space-y-2">
                  {g.items.map((a) => (
                    <div key={a.action_id} className="surface-card rounded-lg p-3 flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <span className="font-mono font-bold mr-2">#{a.rank}</span>
                        <span className="font-semibold">{a.title}</span>
                        <div className="text-xs mt-0.5" style={{ color: "var(--text-muted)" }}>
                          Owner: <strong>{a.owner}</strong> · {a.days_stuck}d stuck · {a.affected_orders_count} order(s)
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => onSendToSim(a)}
                        className="focus-ring min-h-[40px] rounded-lg border px-3 py-1 text-xs font-semibold"
                        style={{ borderColor: "var(--accent)", color: "var(--accent-text)" }}
                      >
                        Simulate
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        ) : (
          <>
            {/* Mobile Cards */}
            <div className="mt-4 space-y-3 md:hidden">
              {visible.map((a) => (
                <div key={a.action_id} className="surface-subtle rounded-xl border p-4 space-y-2" style={{ borderColor: "var(--border-hair)" }}>
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono font-bold text-sm">
                      #{a.rank} · {plainActionType(a.action_type)}
                    </span>
                    <span className="font-bold text-sm tabular-nums" style={{ color: "var(--accent-text)" }}>
                      +{fmtUnits(a.units_unlocked)} u ({fmtInr(a.value_unlocked_inr)})
                    </span>
                  </div>
                  <div className="font-semibold text-base">{a.title}</div>
                  <div className="text-sm" style={{ color: "var(--text-muted)" }}>
                    Owner: <strong style={{ color: "var(--text-ink)" }}>{a.owner}</strong> ({a.owner_role}) · {a.days_stuck}d stuck
                  </div>
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span
                      className="rounded-md px-2 py-0.5 font-semibold"
                      style={{
                        backgroundColor:
                          a.confidence === "High"
                            ? "var(--ok-bg)"
                            : a.confidence === "Medium"
                            ? "var(--warn-bg)"
                            : "var(--danger-bg)",
                        color:
                          a.confidence === "High"
                            ? "var(--ok)"
                            : a.confidence === "Medium"
                            ? "var(--warn)"
                            : "var(--danger)",
                      }}
                    >
                      Confidence: {a.confidence}
                    </span>
                    {a.affected_orders_count > 1 && (
                      <span className="surface-card rounded-md px-2 py-0.5 font-medium" style={{ color: "var(--text-muted)" }}>
                        Also affects {a.affected_orders_count - 1} other {a.affected_orders_count - 1 === 1 ? "order" : "orders"}
                      </span>
                    )}
                  </div>
                  <div className="text-xs" style={{ color: "var(--text-muted)" }}>{a.why_ranked}</div>
                  {a.call_message && (
                    <div className="surface-card rounded-lg p-2.5 text-xs space-y-1.5">
                      <div>{a.call_message}</div>
                      <button
                        type="button"
                        onClick={() => copyMsg(a)}
                        className="focus-ring min-h-[36px] rounded-lg border px-3 py-1 font-semibold"
                        style={{ borderColor: "var(--border-hair)" }}
                      >
                        {copiedId === a.action_id ? "Copied message!" : "Copy Supplier / Owner Message"}
                      </button>
                    </div>
                  )}
                  <button
                    type="button"
                    onClick={() => onSendToSim(a)}
                    className="focus-ring w-full min-h-[44px] rounded-xl font-semibold text-sm text-white"
                    style={{ backgroundColor: "var(--accent)" }}
                  >
                    Simulate in What-If
                  </button>
                </div>
              ))}
            </div>

            {/* Desktop Table */}
            <div className="mt-4 hidden md:block overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b text-sm uppercase" style={{ borderColor: "var(--border-hair)", color: "var(--text-muted)" }}>
                  <tr>
                    <th className="py-2.5 pr-3">Rank</th>
                    <th className="py-2.5 pr-3">Action</th>
                    <th className="py-2.5 pr-3">Part / PO / Vendor</th>
                    <th className="py-2.5 pr-3">Owner</th>
                    <th className="py-2.5 pr-3 text-right">Days Stuck</th>
                    <th className="py-2.5 pr-3 text-right">Units</th>
                    <th className="py-2.5 pr-3 text-right">Pts</th>
                    <th className="py-2.5 pr-3 text-right">Rs Unlocked</th>
                    <th className="py-2.5 pr-3">Why Ranked Here</th>
                    <th className="py-2.5 text-right no-print">Sim</th>
                  </tr>
                </thead>
                <tbody className="divide-y" style={{ borderColor: "var(--border-hair)" }}>
                  {visible.map((a) => (
                    <tr
                      key={a.action_id}
                      id={`chase-row-${a.action_id}`}
                      style={highlightId === a.action_id ? { backgroundColor: "var(--accent-soft)" } : undefined}
                    >
                      <td className="py-3 pr-3 font-mono font-bold">#{a.rank}</td>
                      <td className="py-3 pr-3">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span
                            className="inline-block rounded-md px-2 py-0.5 text-sm font-semibold text-white"
                            style={{ backgroundColor: "var(--bg-hero)" }}
                          >
                            {plainActionType(a.action_type)}
                          </span>
                          <span
                            className="inline-block rounded-md px-2 py-0.5 text-xs font-semibold"
                            style={{
                              backgroundColor:
                                a.confidence === "High"
                                  ? "var(--ok-bg)"
                                  : a.confidence === "Medium"
                                  ? "var(--warn-bg)"
                                  : "var(--danger-bg)",
                              color:
                                a.confidence === "High"
                                  ? "var(--ok)"
                                  : a.confidence === "Medium"
                                  ? "var(--warn)"
                                  : "var(--danger)",
                            }}
                          >
                            Confidence: {a.confidence}
                          </span>
                        </div>
                        <div className="mt-1 font-medium">{a.title}</div>
                        <div className="mt-1 flex flex-wrap items-center gap-1">
                          {a.affected_orders.slice(0, 4).map((so) => (
                            <button
                              key={so}
                              type="button"
                              onClick={() => onInspectOrder(so)}
                              className="focus-ring surface-subtle rounded px-1.5 py-0.5 font-mono text-sm hover:underline"
                            >
                              {so}
                            </button>
                          ))}
                          {a.affected_orders.length > 4 && (
                            <span className="text-sm" style={{ color: "var(--text-muted)" }}>
                              +{a.affected_orders.length - 4} more
                            </span>
                          )}
                          {a.affected_orders_count > 1 && (
                            <span
                              className="surface-subtle rounded px-2 py-0.5 text-xs font-semibold"
                              style={{ color: "var(--text-ink)" }}
                            >
                              Also affects {a.affected_orders_count - 1} other {a.affected_orders_count - 1 === 1 ? "order" : "orders"}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="py-3 pr-3 text-sm">
                        {a.rm_code && <div className="font-mono">{a.rm_code}</div>}
                        {a.po_id && (
                          <button
                            type="button"
                            onClick={() => onInspectPo(a.po_id!)}
                            className="focus-ring font-mono font-semibold hover:underline"
                            style={{ color: "var(--accent-text)" }}
                          >
                            {a.po_id}
                          </button>
                        )}
                        {a.vendor_name && <div style={{ color: "var(--text-muted)" }}>{a.vendor_name}</div>}
                      </td>
                      <td className="py-3 pr-3">
                        <div className="font-semibold">{a.owner}</div>
                        <div className="text-sm" style={{ color: "var(--text-muted)" }}>{a.owner_role}</div>
                      </td>
                      <td className="py-3 pr-3 text-right tabular-nums">{a.days_stuck}d</td>
                      <td className="py-3 pr-3 text-right font-bold tabular-nums" style={{ color: "var(--accent-text)" }}>
                        +{fmtUnits(a.units_unlocked)}
                      </td>
                      <td className="py-3 pr-3 text-right font-semibold tabular-nums">
                        +{a.readiness_points_unlocked.toFixed(1)}
                      </td>
                      <td className="py-3 pr-3 text-right font-semibold tabular-nums" style={{ color: "var(--ok)" }}>
                        {fmtInr(a.value_unlocked_inr)}
                      </td>
                      <td className="py-3 pr-3 text-sm max-w-xs" style={{ color: "var(--text-muted)" }}>
                        {a.why_ranked}
                      </td>
                      <td className="py-3 text-right no-print">
                        <div className="flex justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => setOpenMsgId((p) => (p === a.action_id ? null : a.action_id))}
                            className="focus-ring min-h-[40px] rounded-lg border px-2.5 py-1 text-xs font-semibold"
                            style={{ borderColor: "var(--border-hair)" }}
                          >
                            {openMsgId === a.action_id ? "Hide msg" : "Msg"}
                          </button>
                          <button
                            type="button"
                            onClick={() => copyMsg(a)}
                            className="focus-ring min-h-[40px] rounded-lg border px-2.5 py-1 text-xs font-semibold"
                            style={{ borderColor: "var(--border-hair)" }}
                          >
                            {copiedId === a.action_id ? "Copied!" : "Copy"}
                          </button>
                          <button
                            type="button"
                            onClick={() => onSendToSim(a)}
                            className="focus-ring min-h-[40px] rounded-lg border px-3 py-1 text-xs font-semibold"
                            style={{ borderColor: "var(--accent)", color: "var(--accent-text)" }}
                          >
                            Simulate
                          </button>
                        </div>
                        {openMsgId === a.action_id && a.call_message && (
                          <div className="mt-2 surface-subtle rounded-lg p-2.5 text-left text-xs max-w-sm ml-auto">
                            {a.call_message}
                          </div>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {visibleBase.length > 15 && (
              <div className="mt-4 text-center no-print">
                <button
                  type="button"
                  onClick={() => setShowAll((s) => !s)}
                  className="focus-ring min-h-[44px] rounded-xl border px-4 py-2 text-sm font-semibold"
                  style={{ borderColor: "var(--border-hair)" }}
                >
                  {showAll ? "Show top 15 only" : `Show all ${visibleBase.length} actions`}
                </button>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
