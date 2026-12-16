import { useEffect, useState } from "react";
import { api } from "../api/client";
import type { ChaseAction } from "../types/api";
import { fmtInr, fmtUnits } from "../utils/format";

interface Props {
  asOf: string;
  month: string;
  onSendToSim: (action: ChaseAction) => void;
  onInspectOrder: (soId: string) => void;
  onInspectPo: (poId: string) => void;
}

export function ChaseListView({ asOf, month, onSendToSim, onInspectOrder, onInspectPo }: Props) {
  const [actions, setActions] = useState<ChaseAction[]>([]);
  const [ownerFilter, setOwnerFilter] = useState("");
  const [typeFilter, setTypeFilter] = useState("");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setLoading(true);
    api
      .getActions(asOf, month)
      .then((res) => setActions(res.actions || []))
      .finally(() => setLoading(false));
  }, [asOf, month]);

  const owners = Array.from(new Set(actions.map((a) => a.owner))).sort();
  const types = Array.from(new Set(actions.map((a) => a.action_type))).sort();

  const filtered = actions.filter(
    (a) => (!ownerFilter || a.owner === ownerFilter) && (!typeFilter || a.action_type === typeFilter)
  );

  return (
    <div className="space-y-4">
      <div className="rounded-2xl border border-black/10 bg-white p-5 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-xl font-semibold">Counterfactual Chase List</h2>
            <p className="text-sm text-neutral-600">
              Every action is tested by re-running the readiness engine with that single blocker resolved. Ranked by unlocked INR × urgency × recoverability.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <select
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value)}
              className="rounded-lg border border-black/15 bg-white px-3 py-1.5 text-sm"
            >
              <option value="">All action types</option>
              {types.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
            <select
              value={ownerFilter}
              onChange={(e) => setOwnerFilter(e.target.value)}
              className="rounded-lg border border-black/15 bg-white px-3 py-1.5 text-sm"
            >
              <option value="">All owners</option>
              {owners.map((o) => (
                <option key={o} value={o}>
                  {o}
                </option>
              ))}
            </select>
          </div>
        </div>

        {loading ? (
          <div className="py-12 text-center text-sm text-neutral-500">
            Computing counterfactual chase impact...
          </div>
        ) : (
          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-black/10 text-xs uppercase text-neutral-500">
                <tr>
                  <th className="py-2.5 pr-3">Rank</th>
                  <th className="py-2.5 pr-3">Action</th>
                  <th className="py-2.5 pr-3">Part / PO / Vendor</th>
                  <th className="py-2.5 pr-3">Owner</th>
                  <th className="py-2.5 pr-3 text-right">Days Stuck</th>
                  <th className="py-2.5 pr-3 text-right">Units Unlocked</th>
                  <th className="py-2.5 pr-3 text-right">Pts</th>
                  <th className="py-2.5 pr-3 text-right">Rs Unlocked</th>
                  <th className="py-2.5 pr-3">Why Ranked Here</th>
                  <th className="py-2.5 text-right">Sim</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-black/5">
                {filtered.map((a) => (
                  <tr key={a.action_id} className="hover:bg-[#F7F7F5]">
                    <td className="py-3 pr-3 font-mono font-bold">#{a.rank}</td>
                    <td className="py-3 pr-3">
                      <span className="inline-block rounded-md bg-[#1A1A1A] px-2 py-0.5 text-xs font-semibold text-white">
                        {a.action_type}
                      </span>
                      <div className="mt-1 font-medium text-[#1A1A1A]">{a.title}</div>
                      <div className="mt-0.5 flex flex-wrap gap-1">
                        {a.affected_orders.slice(0, 4).map((so) => (
                          <button
                            key={so}
                            onClick={() => onInspectOrder(so)}
                            className="rounded bg-[#F0F0F0] px-1.5 py-0.5 font-mono text-[11px] hover:bg-[#F2DBCC]"
                          >
                            {so}
                          </button>
                        ))}
                        {a.affected_orders.length > 4 && (
                          <span className="text-[11px] text-neutral-500">
                            +{a.affected_orders.length - 4} more
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="py-3 pr-3 text-xs">
                      {a.rm_code && <div className="font-mono">{a.rm_code}</div>}
                      {a.po_id && (
                        <button
                          onClick={() => onInspectPo(a.po_id!)}
                          className="font-mono font-semibold text-[#C45C26] hover:underline"
                        >
                          {a.po_id}
                        </button>
                      )}
                      {a.vendor_name && <div className="text-neutral-600">{a.vendor_name}</div>}
                    </td>
                    <td className="py-3 pr-3">
                      <div className="font-semibold">{a.owner}</div>
                      <div className="text-xs text-neutral-500">{a.owner_role}</div>
                    </td>
                    <td className="py-3 pr-3 text-right tabular-nums">{a.days_stuck}d</td>
                    <td className="py-3 pr-3 text-right font-bold text-[#C45C26] tabular-nums">
                      +{fmtUnits(a.units_unlocked)}
                    </td>
                    <td className="py-3 pr-3 text-right font-semibold tabular-nums">
                      +{a.readiness_points_unlocked.toFixed(1)}
                    </td>
                    <td className="py-3 pr-3 text-right font-semibold text-emerald-800 tabular-nums">
                      {fmtInr(a.value_unlocked_inr)}
                    </td>
                    <td className="py-3 pr-3 text-xs text-neutral-600 max-w-xs">{a.why_ranked}</td>
                    <td className="py-3 text-right">
                      <button
                        onClick={() => onSendToSim(a)}
                        className="rounded-lg border border-[#C45C26] px-2.5 py-1 text-xs font-semibold text-[#C45C26] hover:bg-[#C45C26] hover:text-white"
                      >
                        Simulate
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
