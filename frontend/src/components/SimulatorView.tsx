import { useEffect, useState } from "react";
import { api } from "../api/client";
import type { ChaseAction, DashboardResponse } from "../types/api";
import { fmtInr, fmtPct, fmtUnits } from "../utils/format";

interface Props {
  asOf: string;
  month: string;
  dashboard: DashboardResponse;
  presetAction: ChaseAction | null;
  onClearPreset: () => void;
}

export function SimulatorView({ asOf, month, dashboard, presetAction, onClearPreset }: Props) {
  const [poId, setPoId] = useState("");
  const [dateShift, setDateShift] = useState(0);
  const [markArrived, setMarkArrived] = useState(false);
  const [approvePo, setApprovePo] = useState(false);
  const [clearIqc, setClearIqc] = useState(false);
  const [rejectQty, setRejectQty] = useState(0);

  const [bomFg, setBomFg] = useState("");
  const [vendorId, setVendorId] = useState("");
  const [vendorMult, setVendorMult] = useState(1.0);
  const [stockRm, setStockRm] = useState("");
  const [stockQty, setStockQty] = useState(0);

  const [vendors, setVendors] = useState<any[]>([]);
  const [simResult, setSimResult] = useState<any>(null);
  const [running, setRunning] = useState(false);

  useEffect(() => {
    api.getSuppliers(asOf).then((r) => setVendors(r.suppliers || []));
  }, [asOf]);

  // Apply preset action from Chase List or Overview
  useEffect(() => {
    if (!presetAction) return;
    setDateShift(0);
    setMarkArrived(false);
    setApprovePo(false);
    setClearIqc(false);
    setRejectQty(0);
    setBomFg("");
    if (presetAction.action_type === "Approve BOM") {
      setBomFg(presetAction.target_key);
      setPoId("");
    } else if (presetAction.po_id) {
      setPoId(presetAction.po_id);
      if (presetAction.action_type === "Approve PO") setApprovePo(true);
      if (presetAction.action_type === "Clear IQC") setClearIqc(true);
      if (presetAction.action_type === "Chase Vendor") setMarkArrived(true);
    }
    onClearPreset();
  }, [presetAction, onClearPreset]);

  const runSim = async (reset = false) => {
    setRunning(true);
    try {
      const payload: Record<string, any> = { as_of: asOf, month };
      if (!reset) {
        if (poId.trim()) {
          const p = poId.trim().toUpperCase();
          if (approvePo) payload.approve_po_ids = [p];
          if (clearIqc) payload.clear_iqc_po_ids = [p];
          if (markArrived) payload.mark_po_arrived = [p];
          if (dateShift !== 0) payload.po_date_shifts = { [p]: dateShift };
          if (rejectQty > 0) payload.reject_po_qty = { [p]: rejectQty };
        }
        if (bomFg) payload.approve_bom_fgs = [bomFg];
        if (vendorId && vendorMult !== 1.0) payload.vendor_reliability_mult = { [vendorId]: vendorMult };
        if (stockRm.trim() && stockQty > 0) payload.add_free_stock = { [stockRm.trim().toUpperCase()]: stockQty };
      }
      const res = await api.simulate(payload);
      setSimResult(res);
    } finally {
      setRunning(false);
    }
  };

  useEffect(() => {
    void runSim(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [asOf, month]);

  const pendingFgs = dashboard.products.filter((p) => !p.bom_approved);
  const candidatePos = Array.from(
    new Set(dashboard.top_actions.map((a) => a.po_id).filter(Boolean))
  ) as string[];

  return (
    <div className="space-y-6">
      <div className="rounded-2xl border border-black/10 bg-white p-5 shadow-sm">
        <h2 className="text-xl font-semibold">What-If Readiness Simulator</h2>
        <p className="text-sm text-neutral-600">
          Test operational decisions before calling suppliers or moving schedules. A no-change run equals baseline identically.
        </p>

        <div className="mt-5 grid grid-cols-1 gap-5 md:grid-cols-3">
          {/* PO Controls */}
          <div className="rounded-xl border border-black/10 bg-[#F7F7F5] p-4 space-y-3">
            <div className="text-xs font-bold uppercase tracking-wider text-neutral-500">
              1. Purchase Order Intervention
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">PO ID (e.g. PO-4785, PO-5427)</label>
              <input
                value={poId}
                onChange={(e) => setPoId(e.target.value)}
                list="candidate-pos"
                placeholder="Enter or pick PO ID"
                className="w-full rounded-lg border border-black/15 bg-white px-3 py-1.5 text-sm font-mono"
              />
              <datalist id="candidate-pos">
                {candidatePos.map((p) => (
                  <option key={p} value={p} />
                ))}
              </datalist>
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">
                Move promised date: <strong>{dateShift > 0 ? `+${dateShift}d later` : `${dateShift}d earlier`}</strong>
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
            <div className="space-y-1.5 text-sm">
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={approvePo} onChange={(e) => setApprovePo(e.target.checked)} />
                Approve draft PO
              </label>
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={clearIqc} onChange={(e) => setClearIqc(e.target.checked)} />
                Clear waiting IQC
              </label>
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={markArrived} onChange={(e) => setMarkArrived(e.target.checked)} />
                Mark PO arrived & QC passed today
              </label>
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Simulate rejected units on PO</label>
              <input
                type="number"
                min={0}
                value={rejectQty}
                onChange={(e) => setRejectQty(Number(e.target.value))}
                className="w-full rounded-lg border border-black/15 bg-white px-3 py-1.5 text-sm tabular-nums"
              />
            </div>
          </div>

          {/* Vendor & BOM */}
          <div className="rounded-xl border border-black/10 bg-[#F7F7F5] p-4 space-y-3">
            <div className="text-xs font-bold uppercase tracking-wider text-neutral-500">
              2. Supplier Reliability & BOM Gate
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Approve Pending BOM</label>
              <select
                value={bomFg}
                onChange={(e) => setBomFg(e.target.value)}
                className="w-full rounded-lg border border-black/15 bg-white px-3 py-1.5 text-sm"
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
                value={vendorId}
                onChange={(e) => setVendorId(e.target.value)}
                className="w-full rounded-lg border border-black/15 bg-white px-3 py-1.5 text-sm"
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

          {/* Emergency Free Stock */}
          <div className="rounded-xl border border-black/10 bg-[#F7F7F5] p-4 space-y-3 flex flex-col justify-between">
            <div className="space-y-3">
              <div className="text-xs font-bold uppercase tracking-wider text-neutral-500">
                3. Add Emergency / Alternate Stock
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Raw Material Code (e.g. RM-IGN-0001)</label>
                <input
                  value={stockRm}
                  onChange={(e) => setStockRm(e.target.value)}
                  placeholder="RM-..."
                  className="w-full rounded-lg border border-black/15 bg-white px-3 py-1.5 text-sm font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Extra Usable Free Stock Units</label>
                <input
                  type="number"
                  min={0}
                  value={stockQty}
                  onChange={(e) => setStockQty(Number(e.target.value))}
                  className="w-full rounded-lg border border-black/15 bg-white px-3 py-1.5 text-sm tabular-nums"
                />
              </div>
            </div>

            <div className="flex gap-2 pt-2">
              <button
                onClick={() => void runSim(false)}
                disabled={running}
                className="flex-1 rounded-xl bg-[#C45C26] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#A84B1F] disabled:opacity-50"
              >
                {running ? "Running..." : "Run What-If"}
              </button>
              <button
                onClick={() => {
                  setPoId("");
                  setDateShift(0);
                  setMarkArrived(false);
                  setApprovePo(false);
                  setClearIqc(false);
                  setRejectQty(0);
                  setBomFg("");
                  setVendorId("");
                  setVendorMult(1.0);
                  setStockRm("");
                  setStockQty(0);
                  void runSim(true);
                }}
                className="rounded-xl border border-black/15 bg-white px-3.5 py-2.5 text-sm font-semibold hover:bg-neutral-100"
              >
                Reset
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Before vs After Comparison */}
      {simResult && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <div className="rounded-2xl border border-black/10 bg-white p-5 shadow-sm">
            <h3 className="text-lg font-semibold mb-4">Before vs After Impact</h3>
            <div className="grid grid-cols-3 gap-4 text-center">
              <div className="rounded-xl bg-[#F7F7F5] p-3">
                <div className="text-xs text-neutral-500">Baseline</div>
                <div className="mt-1 text-2xl font-bold tabular-nums">
                  {fmtPct(simResult.baseline.expected_pct)}
                </div>
                <div className="text-xs text-neutral-600 tabular-nums">
                  {fmtUnits(simResult.baseline.expected_units)} u
                </div>
              </div>
              <div className="rounded-xl border-2 border-[#C45C26] bg-[#F2DBCC]/35 p-3">
                <div className="text-xs text-[#A84B1F] font-semibold">Simulated</div>
                <div className="mt-1 text-2xl font-bold tabular-nums text-[#C45C26]">
                  {fmtPct(simResult.simulated.expected_pct)}
                </div>
                <div className="text-xs text-neutral-700 tabular-nums">
                  {fmtUnits(simResult.simulated.expected_units)} u
                </div>
              </div>
              <div className="rounded-xl bg-[#1A1A1A] p-3 text-white">
                <div className="text-xs text-neutral-300">Net Change</div>
                <div className="mt-1 text-2xl font-bold tabular-nums">
                  {simResult.delta_pct_points >= 0 ? "+" : ""}
                  {simResult.delta_pct_points.toFixed(2)} pts
                </div>
                <div className="text-xs text-neutral-300 tabular-nums">
                  {simResult.delta_units >= 0 ? "+" : ""}
                  {fmtUnits(simResult.delta_units)} u · {fmtInr(simResult.delta_value_at_risk_inr)} risk
                </div>
              </div>
            </div>

            {simResult.resolved_action_ids.length > 0 && (
              <div className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-900">
                <strong>Resolved {simResult.resolved_action_ids.length} blocker(s):</strong>{" "}
                {simResult.resolved_action_ids.join(", ")}
              </div>
            )}
          </div>

          <div className="rounded-2xl border border-black/10 bg-white p-5 shadow-sm">
            <h3 className="text-lg font-semibold mb-3">Updated Top Chase Actions</h3>
            <div className="space-y-2 max-h-64 overflow-y-auto">
              {simResult.simulated_actions.slice(0, 6).map((a: ChaseAction) => (
                <div
                  key={a.action_id}
                  className="flex items-center justify-between rounded-lg border border-black/10 px-3 py-2 text-sm"
                >
                  <div>
                    <span className="font-mono font-bold mr-2">#{a.rank}</span>
                    <span className="font-medium">{a.title}</span>
                    <div className="text-xs text-neutral-500">Owner: {a.owner}</div>
                  </div>
                  <div className="text-right tabular-nums text-xs font-semibold text-[#C45C26]">
                    +{fmtUnits(a.units_unlocked)} u
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
