import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "../api/client";
import type { ChaseAction, DashboardResponse } from "../types/api";
import { fmtActionId, fmtInr, fmtPct, fmtUnits, plainActionType } from "../utils/format";
import { ErrorRetryCard, SkeletonCards } from "./QueryState";

interface Props {
  asOf: string;
  month: string;
  dashboard: DashboardResponse;
  presetAction: ChaseAction | null;
  onClearPreset: () => void;
}

export function SimulatorView({ asOf, month, dashboard, presetAction, onClearPreset }: Props) {
  const [poIds, setPoIds] = useState<string[]>(() =>
    presetAction && presetAction.action_type !== "Approve BOM" && presetAction.po_id ? [presetAction.po_id] : []
  );
  const [poSearch, setPoSearch] = useState("");
  const [dateShift, setDateShift] = useState(0);
  const [markArrived, setMarkArrived] = useState(false);
  const [expeditePo, setExpeditePo] = useState(() =>
    Boolean(presetAction?.po_id && (presetAction.action_type === "Approve PO" || presetAction.action_type === "Chase Vendor"))
  );
  const [approvePo, setApprovePo] = useState(false);
  const [clearIqc, setClearIqc] = useState(() => Boolean(presetAction?.po_id && presetAction.action_type === "Clear IQC"));
  const [rejectPct, setRejectPct] = useState(0);

  const [bomFg, setBomFg] = useState(() => (presetAction?.action_type === "Approve BOM" ? presetAction.target_key : ""));
  const [vendorId, setVendorId] = useState("");
  const [vendorMult, setVendorMult] = useState(1.0);
  const [stockRm, setStockRm] = useState(() =>
    presetAction && !presetAction.po_id && presetAction.action_type !== "Approve BOM" && presetAction.rm_code
      ? presetAction.rm_code
      : ""
  );
  const [stockQty, setStockQty] = useState(() =>
    presetAction && !presetAction.po_id && presetAction.action_type !== "Approve BOM" && presetAction.rm_code
      ? Math.max(100, Math.round(presetAction.units_unlocked))
      : 0
  );

  const [debouncedPayload, setDebouncedPayload] = useState<Record<string, any>>({
    as_of: asOf,
    month,
  });

  const supQuery = useQuery({
    queryKey: ["suppliers", asOf, month],
    queryFn: () => api.getSuppliers(asOf, month),
  });

  const actionsQuery = useQuery({
    queryKey: ["actions", asOf, month],
    queryFn: () => api.getActions(asOf, month),
  });

  const vendors: any[] = supQuery.data?.suppliers || [];
  const allActions: ChaseAction[] = actionsQuery.data?.actions || dashboard.top_actions;

  // Searchable PO catalog derived from open actions
  const poCatalog = useMemo(() => {
    const map = new Map<
      string,
      { po_id: string; rm_code: string; vendor_id: string; vendor_name: string; action_type: string; promised_date: string | null }
    >();
    for (const a of allActions) {
      if (a.po_id && !map.has(a.po_id)) {
        map.set(a.po_id, {
          po_id: a.po_id,
          rm_code: a.rm_code || "",
          vendor_id: a.vendor_id || "",
          vendor_name: a.vendor_name || "",
          action_type: a.action_type,
          promised_date: a.promised_date ?? null,
        });
      }
    }
    return Array.from(map.values());
  }, [allActions]);

  // Searchable RM catalog derived from actions
  const rmCatalog = useMemo(() => {
    const map = new Map<string, string>();
    for (const a of allActions) {
      if (a.rm_code && !map.has(a.rm_code)) map.set(a.rm_code, a.rm_name || a.rm_code);
    }
    return Array.from(map.entries()).map(([code, name]) => ({ code, name }));
  }, [allActions]);

  const filteredPos = useMemo(() => {
    const q = poSearch.trim().toLowerCase();
    if (!q) return poCatalog;
    return poCatalog.filter(
      (p) =>
        p.po_id.toLowerCase().includes(q) ||
        p.rm_code.toLowerCase().includes(q) ||
        p.vendor_name.toLowerCase().includes(q)
    );
  }, [poCatalog, poSearch]);

  // Note: presetAction initializes state via lazy useState initializers on key change; reset clears it.

  // Build debounced simulation payload (250ms) so every control auto-runs smoothly
  useEffect(() => {
    const t = window.setTimeout(() => {
      const payload: Record<string, any> = { as_of: asOf, month };
      if (poIds.length > 0) {
        if (expeditePo) payload.expedite_po_ids = poIds;
        if (approvePo) payload.approve_po_ids = poIds;
        if (clearIqc) payload.clear_iqc_po_ids = poIds;
        if (markArrived) payload.mark_po_arrived = poIds;
        if (dateShift !== 0) {
          payload.po_date_shifts = Object.fromEntries(poIds.map((id) => [id, dateShift]));
        }
        if (rejectPct > 0) {
          payload.reject_po_qty = Object.fromEntries(poIds.map((id) => [id, rejectPct * 5]));
        }
      }
      if (bomFg) payload.approve_bom_fgs = [bomFg];
      if (vendorId && vendorMult !== 1.0) payload.vendor_reliability_mult = { [vendorId]: vendorMult };
      if (stockRm && stockQty > 0) payload.add_free_stock = { [stockRm]: stockQty };
      setDebouncedPayload(payload);
    }, 250);
    return () => window.clearTimeout(t);
  }, [asOf, month, poIds, expeditePo, approvePo, clearIqc, markArrived, dateShift, rejectPct, bomFg, vendorId, vendorMult, stockRm, stockQty]);

  const simQuery = useQuery({
    queryKey: ["simulate", debouncedPayload],
    queryFn: () => api.simulate(debouncedPayload),
  });

  const resetAll = () => {
    setPoIds([]);
    setPoSearch("");
    setDateShift(0);
    setMarkArrived(false);
    setExpeditePo(false);
    setApprovePo(false);
    setClearIqc(false);
    setRejectPct(0);
    setBomFg("");
    setVendorId("");
    setVendorMult(1.0);
    setStockRm("");
    setStockQty(0);
    onClearPreset();
  };

  const activePoEntry = useMemo(() => {
    const targetId = poIds[0] || poCatalog[0]?.po_id;
    return targetId ? poCatalog.find((p) => p.po_id === targetId) : undefined;
  }, [poIds, poCatalog]);

  const selectedPoIsOverdue = Boolean(activePoEntry?.promised_date && activePoEntry.promised_date < asOf);

  // Preset scenario helpers
  const applyLate5Days = () => {
    if (!activePoEntry || selectedPoIsOverdue) return;
    setPoIds([activePoEntry.po_id]);
    setDateShift(5);
    setExpeditePo(false);
    setMarkArrived(false);
  };

  const applyApproveAllVendor = () => {
    const targetVendor = vendorId || poCatalog.find((p) => p.action_type === "Approve PO")?.vendor_id || vendors[0]?.vendor_id;
    if (!targetVendor) return;
    setVendorId(targetVendor);
    const vPos = poCatalog.filter((p) => p.vendor_id === targetVendor).map((p) => p.po_id);
    if (vPos.length > 0) {
      setPoIds(vPos);
      setApprovePo(true);
    } else {
      setVendorMult(1.25);
    }
  };

  const applyReject10Pct = () => {
    const target = poIds[0] || poCatalog[0]?.po_id;
    if (!target) return;
    setPoIds([target]);
    setRejectPct(10);
    setExpeditePo(false);
    setMarkArrived(false);
  };

  const pendingFgs = dashboard.products.filter((p) => !p.bom_approved);

  return (
    <div className="space-y-5">
      {/* Sticky Before vs After Comparison */}
      <div className="surface-card sticky top-[62px] z-20 rounded-2xl p-4 shadow-sm">
        {simQuery.isLoading && !simQuery.data ? (
          <SkeletonCards count={3} />
        ) : simQuery.isError ? (
          <ErrorRetryCard error={simQuery.error} onRetry={() => void simQuery.refetch()} />
        ) : simQuery.data ? (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 text-center items-center">
            <div className="surface-subtle rounded-xl p-3">
              <div className="text-xs font-semibold uppercase" style={{ color: "var(--text-muted)" }}>
                Baseline ({month})
              </div>
              <div data-testid="sim-baseline-pct" className="mt-0.5 text-2xl font-bold tabular-nums">
                {fmtPct(simQuery.data.baseline.expected_pct)}
              </div>
              <div className="text-xs tabular-nums" style={{ color: "var(--text-muted)" }}>
                {fmtUnits(simQuery.data.baseline.expected_units)} units · {fmtInr(simQuery.data.baseline.value_at_risk_inr)} risk
              </div>
            </div>

            <div className="rounded-xl border-2 p-3" style={{ borderColor: "var(--accent)", backgroundColor: "var(--accent-soft)" }}>
              <div className="text-xs font-bold uppercase" style={{ color: "var(--accent-soft-ink)" }}>
                Simulated {simQuery.isFetching ? "(updating…)" : ""}
              </div>
              <div className="mt-0.5 text-2xl font-bold tabular-nums" style={{ color: "var(--accent-text)" }}>
                {fmtPct(simQuery.data.simulated.expected_pct)}
              </div>
              <div className="text-xs tabular-nums" style={{ color: "var(--accent-soft-ink)" }}>
                {fmtUnits(simQuery.data.simulated.expected_units)} units · {fmtInr(simQuery.data.simulated.value_at_risk_inr)} risk
              </div>
            </div>

            <div className="rounded-xl p-3" style={{ backgroundColor: "var(--bg-hero)", color: "var(--text-hero)" }}>
              <div className="text-xs uppercase" style={{ color: "var(--text-hero-muted)" }}>Net Change</div>
              <div className="mt-0.5 text-2xl font-bold tabular-nums">
                {simQuery.data.delta_pct_points >= 0 ? "+" : ""}
                {simQuery.data.delta_pct_points.toFixed(2)} pts
              </div>
              <div data-testid="sim-delta-units" className="text-xs tabular-nums" style={{ color: "var(--text-hero-muted)" }}>
                {simQuery.data.delta_units >= 0 ? "+" : ""}
                {fmtUnits(simQuery.data.delta_units)} u ·{" "}
                {simQuery.data.delta_value_at_risk_inr !== null
                  ? `${simQuery.data.delta_value_at_risk_inr <= 0 ? "" : "+"}${fmtInr(simQuery.data.delta_value_at_risk_inr)} risk`
                  : "Unknown risk"}
              </div>
            </div>
          </div>
        ) : null}
      </div>

      {/* Controls & Preset Scenarios */}
      <div className="surface-card rounded-2xl p-5 shadow-sm space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-xl font-semibold">What-If Readiness Simulator</h1>
            <p className="text-sm" style={{ color: "var(--text-muted)" }}>
              Auto-runs as you adjust controls (with 500-draw uncertainty range). Clicking Simulate from What to Chase runs &ldquo;Expedite PO&rdquo; (on-time arrival at supplier quality pass rate) so before/after matches the chase list. No-change run equals baseline identically.
            </p>
          </div>
          <button
            type="button"
            onClick={resetAll}
            className="focus-ring min-h-[44px] rounded-xl border px-4 py-2 text-sm font-semibold"
            style={{ borderColor: "var(--border-hair)" }}
          >
            Reset to Baseline
          </button>
        </div>

        {/* Preset Scenario Buttons */}
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-bold uppercase tracking-wider mr-1" style={{ color: "var(--text-muted)" }}>
            Presets:
          </span>
          <button
            type="button"
            disabled={selectedPoIsOverdue}
            onClick={applyLate5Days}
            className="focus-ring surface-subtle min-h-[40px] rounded-xl border px-3 py-1.5 text-xs font-semibold disabled:opacity-50 disabled:cursor-not-allowed"
            style={{ borderColor: "var(--border-hair)" }}
          >
            Supplier delivers 5 days late
          </button>
          <button
            type="button"
            onClick={applyApproveAllVendor}
            className="focus-ring surface-subtle min-h-[40px] rounded-xl border px-3 py-1.5 text-xs font-semibold"
            style={{ borderColor: "var(--border-hair)" }}
          >
            Approve all pending POs for this vendor
          </button>
          <button
            type="button"
            onClick={applyReject10Pct}
            className="focus-ring surface-subtle min-h-[40px] rounded-xl border px-3 py-1.5 text-xs font-semibold"
            style={{ borderColor: "var(--border-hair)" }}
          >
            Quality rejects 10%
          </button>
        </div>
        {selectedPoIsOverdue && (
          <p data-testid="overdue-date-note" className="text-xs" style={{ color: "var(--text-muted)" }}>
            This PO is already overdue, so moving its date does not mean a later delivery.
          </p>
        )}

        <div className="grid grid-cols-1 gap-5 md:grid-cols-3">
          {/* 1. Searchable PO Picker */}
          <div className="surface-subtle rounded-xl border p-4 space-y-3" style={{ borderColor: "var(--border-hair)" }}>
            <div className="text-xs font-bold uppercase tracking-wider" style={{ color: "var(--text-muted)" }}>
              1. Purchase Order Intervention
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Search PO / Part / Vendor</label>
              <input
                value={poSearch}
                onChange={(e) => setPoSearch(e.target.value)}
                placeholder="Filter PO list..."
                className="focus-ring surface-card w-full min-h-[40px] rounded-lg px-3 py-1.5 text-sm mb-1.5"
              />
              <select
                aria-label="Select Purchase Order"
                value={poIds[0] || ""}
                onChange={(e) => setPoIds(e.target.value ? [e.target.value] : [])}
                className="focus-ring surface-card w-full min-h-[44px] rounded-lg px-3 py-1.5 text-sm font-mono"
              >
                <option value="">-- Select PO ({filteredPos.length}) --</option>
                {filteredPos.map((p) => (
                  <option key={p.po_id} value={p.po_id}>
                    {p.po_id} · {p.rm_code} · {p.vendor_name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium mb-1">
                Move promised date: <strong>{dateShift > 0 ? `+${dateShift}d later` : `${dateShift}d`}</strong>
              </label>
              <input
                type="range"
                min={-21}
                max={21}
                value={dateShift}
                onChange={(e) => setDateShift(Number(e.target.value))}
                className="w-full accent-[#C45C26]"
              />
            </div>

            <div className="space-y-2 text-sm">
              <label className="flex items-start gap-2 min-h-[32px]">
                <input className="mt-1" type="checkbox" checked={expeditePo} onChange={(e) => setExpeditePo(e.target.checked)} />
                <span>
                  Expedite PO <span className="text-xs" style={{ color: "var(--text-muted)" }}>(best case: arrives on time at supplier quality pass rate — matches What to Chase)</span>
                </span>
              </label>
              <label className="flex items-start gap-2 min-h-[32px]">
                <input className="mt-1" type="checkbox" checked={approvePo} onChange={(e) => setApprovePo(e.target.checked)} />
                <span>
                  Approve draft PO only <span className="text-xs" style={{ color: "var(--text-muted)" }}>(supplier delay risk still applies)</span>
                </span>
              </label>
              <label className="flex items-start gap-2 min-h-[32px]">
                <input className="mt-1" type="checkbox" checked={clearIqc} onChange={(e) => setClearIqc(e.target.checked)} />
                <span>Clear waiting quality check</span>
              </label>
              <label className="flex items-start gap-2 min-h-[32px]">
                <input className="mt-1" type="checkbox" checked={markArrived} onChange={(e) => setMarkArrived(e.target.checked)} />
                <span>
                  Mark PO arrived &amp; quality passed today <span className="text-xs" style={{ color: "var(--text-muted)" }}>(releases full remaining PO qty into shared stock)</span>
                </span>
              </label>
            </div>

            <div>
              <label className="block text-xs font-medium mb-1">
                Quality reject severity: <strong>{rejectPct}%</strong>
              </label>
              <input
                type="range"
                min={0}
                max={50}
                step={5}
                value={rejectPct}
                onChange={(e) => setRejectPct(Number(e.target.value))}
                className="w-full accent-[#C45C26]"
              />
            </div>
          </div>

          {/* 2. Vendor & BOM */}
          <div className="surface-subtle rounded-xl border p-4 space-y-3" style={{ borderColor: "var(--border-hair)" }}>
            <div className="text-xs font-bold uppercase tracking-wider" style={{ color: "var(--text-muted)" }}>
              2. Supplier Reliability &amp; BOM Gate
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Approve Pending BOM</label>
              <select
                aria-label="Approve Pending BOM"
                value={bomFg}
                onChange={(e) => setBomFg(e.target.value)}
                className="focus-ring surface-card w-full min-h-[44px] rounded-lg px-3 py-1.5 text-sm"
              >
                <option value="">None</option>
                {pendingFgs.map((f) => (
                  <option key={f.fg_code} value={f.fg_code}>
                    {f.fg_code} · {f.fg_name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Adjust Vendor Reliability</label>
              <select
                aria-label="Adjust Vendor Reliability"
                value={vendorId}
                onChange={(e) => setVendorId(e.target.value)}
                className="focus-ring surface-card w-full min-h-[44px] rounded-lg px-3 py-1.5 text-sm"
              >
                <option value="">Select vendor</option>
                {vendors.map((v) => (
                  <option key={v.vendor_id} value={v.vendor_id}>
                    {v.vendor_id} · {v.name} (med {v.median_delay_days ?? "?"}d)
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">
                Reliability Multiplier: <strong>{(vendorMult * 100).toFixed(0)}%</strong>
              </label>
              <input
                type="range"
                min={0.5}
                max={1.5}
                step={0.05}
                value={vendorMult}
                onChange={(e) => setVendorMult(Number(e.target.value))}
                className="w-full accent-[#C45C26]"
              />
            </div>
          </div>

          {/* 3. Searchable RM Stock */}
          <div className="surface-subtle rounded-xl border p-4 space-y-3" style={{ borderColor: "var(--border-hair)" }}>
            <div className="text-xs font-bold uppercase tracking-wider" style={{ color: "var(--text-muted)" }}>
              3. Add Emergency Free Stock
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Select Raw Material</label>
              <select
                aria-label="Select Raw Material"
                value={stockRm}
                onChange={(e) => setStockRm(e.target.value)}
                className="focus-ring surface-card w-full min-h-[44px] rounded-lg px-3 py-1.5 text-sm font-mono"
              >
                <option value="">None</option>
                {rmCatalog.map((r) => (
                  <option key={r.code} value={r.code}>
                    {r.code} · {r.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Extra Usable Free Stock Units</label>
              <input
                type="number"
                min={0}
                value={stockQty}
                onChange={(e) => setStockQty(Number(e.target.value))}
                className="focus-ring surface-card w-full min-h-[44px] rounded-lg px-3 py-1.5 text-sm tabular-nums"
              />
            </div>
          </div>
        </div>
      </div>

      {/* Resolved & Updated Chase Actions */}
      {simQuery.data && (
        <div className="surface-card rounded-2xl p-5 shadow-sm space-y-3">
          <h2 className="text-lg font-semibold">Updated Top Chase Actions</h2>
          {simQuery.data.resolved_action_ids.length > 0 && (
            <div
              className="rounded-xl border p-3 text-sm"
              style={{ backgroundColor: "var(--ok-bg)", borderColor: "var(--ok-border)", color: "var(--ok)" }}
            >
              <strong>Resolved {simQuery.data.resolved_action_ids.length} blocker(s):</strong>{" "}
              {simQuery.data.resolved_action_ids.map(fmtActionId).join(", ")}
            </div>
          )}
          <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
            {simQuery.data.simulated_actions.slice(0, 6).map((a: ChaseAction) => (
              <div
                key={a.action_id}
                className="surface-subtle rounded-xl border px-3.5 py-2.5 flex items-center justify-between text-sm"
                style={{ borderColor: "var(--border-hair)" }}
              >
                <div>
                  <span className="font-mono font-bold mr-2">#{a.rank}</span>
                  <span className="font-medium">{plainActionType(a.action_type)}: {a.title}</span>
                  <div className="text-xs" style={{ color: "var(--text-muted)" }}>Owner: {a.owner}</div>
                </div>
                <span className="font-bold tabular-nums shrink-0 ml-2" style={{ color: "var(--accent-text)" }}>
                  +{fmtUnits(a.units_unlocked)} u
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
