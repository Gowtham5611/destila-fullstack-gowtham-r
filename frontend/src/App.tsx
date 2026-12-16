import { useEffect, useState } from "react";
import { api } from "./api/client";
import { BacktestView } from "./components/BacktestView";
import { ChaseListView } from "./components/ChaseListView";
import { DrilldownView, type DrillNode } from "./components/DrilldownView";
import { InboxView } from "./components/InboxView";
import { OverviewView } from "./components/OverviewView";
import { SimulatorView } from "./components/SimulatorView";
import { TrustAndSuppliersView } from "./components/TrustAndSuppliersView";
import type { ChaseAction, DashboardResponse } from "./types/api";

type TabKey = "overview" | "drilldown" | "chase" | "simulate" | "inbox" | "backtest" | "trust";

export function App() {
  const [asOf, setAsOf] = useState("2026-12-15");
  const [month, setMonth] = useState("2026-12");
  const [tab, setTab] = useState<TabKey>("overview");
  const [drillNode, setDrillNode] = useState<DrillNode>({ level: "month" });
  const [simPreset, setSimPreset] = useState<ChaseAction | null>(null);
  const [trustSub, setTrustSub] = useState<"trust" | "suppliers">("trust");

  const [dashboard, setDashboard] = useState<DashboardResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setLoading(true);
    setError(null);
    api
      .getDashboard(asOf, month)
      .then((res) => setDashboard(res))
      .catch((e) => setError(e.message || "Failed to load readiness dashboard"))
      .finally(() => setLoading(false));
  }, [asOf, month]);

  const handleSendToSim = (action: ChaseAction) => {
    setSimPreset(action);
    setTab("simulate");
  };

  const navItems: Array<{ key: TabKey; label: string; badge?: string }> = [
    { key: "overview", label: "Overview" },
    { key: "drilldown", label: "Drill-Down" },
    { key: "chase", label: "Chase List" },
    { key: "simulate", label: "What-If" },
    { key: "inbox", label: "Value Chain Inbox", badge: "Bonus" },
    { key: "backtest", label: "Back-Test" },
    { key: "trust", label: "Data Trust & Suppliers" },
  ];

  return (
    <div className="min-h-screen bg-[#F7F7F5] text-[#1A1A1A]">
      {/* Sticky Top Header with Global as_of & Month Pickers */}
      <header className="sticky top-0 z-30 border-b border-black/10 bg-[#F7F7F5]/95 backdrop-blur">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3">
          <div className="flex items-center gap-3">
            <span className="text-lg font-bold tracking-tight">
              Destila <span className="text-[#C45C26]">·</span> Factory Readiness
            </span>
            <span className="hidden rounded-full bg-white px-2.5 py-0.5 text-xs font-medium text-neutral-600 border border-black/10 sm:inline-block">
              Decision Layer
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-3 text-sm">
            <label className="flex items-center gap-1.5">
              <span className="text-xs font-semibold uppercase text-neutral-500">As of</span>
              <input
                type="date"
                value={asOf}
                onChange={(e) => setAsOf(e.target.value)}
                className="rounded-lg border border-black/15 bg-white px-2.5 py-1 text-sm font-mono"
              />
            </label>

            <label className="flex items-center gap-1.5">
              <span className="text-xs font-semibold uppercase text-neutral-500">Plan</span>
              <select
                value={month}
                onChange={(e) => setMonth(e.target.value)}
                className="rounded-lg border border-black/15 bg-white px-2.5 py-1 text-sm font-mono"
              >
                {(dashboard?.available_months || ["2026-10", "2026-11", "2026-12", "2027-01"]).map((m) => (
                  <option key={m} value={m}>
                    {m} {m === "2027-01" ? "(Draft)" : ""}
                  </option>
                ))}
              </select>
            </label>

            <div className="hidden items-center gap-1 xl:flex">
              <button
                onClick={() => {
                  setAsOf("2026-11-01");
                  setMonth("2026-11");
                }}
                className="rounded-md bg-white border border-black/10 px-2 py-1 text-xs font-medium hover:bg-neutral-100"
              >
                Nov 1
              </button>
              <button
                onClick={() => {
                  setAsOf("2026-12-15");
                  setMonth("2026-12");
                }}
                className="rounded-md bg-white border border-black/10 px-2 py-1 text-xs font-medium hover:bg-neutral-100"
              >
                Today (Dec 15)
              </button>
            </div>
          </div>
        </div>

        {/* Navigation Tabs */}
        <div className="mx-auto flex max-w-7xl gap-1 overflow-x-auto px-4 pb-2">
          {navItems.map((n) => (
            <button
              key={n.key}
              onClick={() => setTab(n.key)}
              className={`flex items-center gap-1.5 whitespace-nowrap rounded-lg px-3.5 py-1.5 text-sm font-semibold transition ${
                tab === n.key
                  ? "bg-[#1A1A1A] text-white"
                  : "text-neutral-700 hover:bg-black/5"
              }`}
            >
              {n.label}
              {n.badge && (
                <span className="rounded-full bg-[#C45C26] px-1.5 py-0.5 text-[10px] font-bold text-white">
                  {n.badge}
                </span>
              )}
            </button>
          ))}
        </div>
      </header>

      {/* Main Content */}
      <main className="mx-auto max-w-7xl px-4 py-6">
        {loading && !dashboard && (
          <div className="rounded-2xl border border-black/10 bg-white p-12 text-center text-base text-neutral-600">
            Computing readiness score, Monte Carlo bands, and chase actions as of {asOf}...
          </div>
        )}

        {error && (
          <div className="rounded-2xl border border-red-300 bg-red-50 p-6 text-red-900">
            <strong>Error loading readiness engine:</strong> {error}
          </div>
        )}

        {dashboard && (
          <>
            {tab === "overview" && (
              <OverviewView
                data={dashboard}
                onDrillDay={(day) => {
                  setDrillNode({ level: "day", day });
                  setTab("drilldown");
                }}
                onDrillOrder={(soId) => {
                  setDrillNode({ level: "order", soId });
                  setTab("drilldown");
                }}
                onDrillProduct={(fgCode) => {
                  setDrillNode({ level: "product", fgCode });
                  setTab("drilldown");
                }}
                onGoChase={() => setTab("chase")}
                onSendActionToSim={handleSendToSim}
                onGoDataTrust={() => {
                  setTrustSub("trust");
                  setTab("trust");
                }}
              />
            )}

            {tab === "drilldown" && (
              <DrilldownView
                asOf={asOf}
                month={month}
                dashboard={dashboard}
                node={drillNode}
                onNavigate={(n) => setDrillNode(n)}
              />
            )}

            {tab === "chase" && (
              <ChaseListView
                asOf={asOf}
                month={month}
                onSendToSim={handleSendToSim}
                onInspectOrder={(soId) => {
                  setDrillNode({ level: "order", soId });
                  setTab("drilldown");
                }}
                onInspectPo={(poId) => {
                  setDrillNode({ level: "po", poId });
                  setTab("drilldown");
                }}
              />
            )}

            {tab === "simulate" && (
              <SimulatorView
                asOf={asOf}
                month={month}
                dashboard={dashboard}
                presetAction={simPreset}
                onClearPreset={() => setSimPreset(null)}
              />
            )}

            {tab === "inbox" && (
              <InboxView
                asOf={asOf}
                onInspectOrder={(soId) => {
                  setDrillNode({ level: "order", soId });
                  setTab("drilldown");
                }}
                onInspectPo={(poId) => {
                  setDrillNode({ level: "po", poId });
                  setTab("drilldown");
                }}
              />
            )}

            {tab === "backtest" && <BacktestView asOf={asOf} />}

            {tab === "trust" && (
              <TrustAndSuppliersView asOf={asOf} month={month} initialSub={trustSub} />
            )}
          </>
        )}
      </main>
    </div>
  );
}

export default App;
