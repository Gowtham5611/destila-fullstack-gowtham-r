import { lazy, Suspense, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Moon, Search, SlidersHorizontal, Sun, Monitor, X, Presentation, HelpCircle } from "lucide-react";
import { api } from "./api/client";
import { OverviewView } from "./components/OverviewView";
import { type DrillNode } from "./components/DrilldownView";
import { GuidedTourModal } from "./components/GuidedTour";
import {
  ErrorBoundary,
  ErrorRetryCard,
  SkeletonCards,
  SkeletonTable,
} from "./components/QueryState";
import { useTheme, type ThemePref } from "./hooks/useTheme";
import { useUrlState, type TabKey } from "./hooks/useUrlState";
import type { ChaseAction, DashboardResponse } from "./types/api";

const MorningBriefView = lazy(() =>
  import("./components/MorningBriefView").then((m) => ({ default: m.MorningBriefView }))
);
const DrilldownView = lazy(() =>
  import("./components/DrilldownView").then((m) => ({ default: m.DrilldownView }))
);
const ChaseListView = lazy(() =>
  import("./components/ChaseListView").then((m) => ({ default: m.ChaseListView }))
);
const StartNowView = lazy(() =>
  import("./components/StartNowView").then((m) => ({ default: m.StartNowView }))
);
const SimulatorView = lazy(() =>
  import("./components/SimulatorView").then((m) => ({ default: m.SimulatorView }))
);
const InboxView = lazy(() =>
  import("./components/InboxView").then((m) => ({ default: m.InboxView }))
);
const BacktestView = lazy(() =>
  import("./components/BacktestView").then((m) => ({ default: m.BacktestView }))
);
const TrustAndSuppliersView = lazy(() =>
  import("./components/TrustAndSuppliersView").then((m) => ({
    default: m.TrustAndSuppliersView,
  }))
);
const AboutView = lazy(() =>
  import("./components/AboutView").then((m) => ({ default: m.AboutView }))
);

export function App() {
  const { asOf, month, tab, setAsOf, setMonth, setAsOfAndMonth, setTab } = useUrlState();
  const { pref, setPref } = useTheme();
  const queryClient = useQueryClient();

  const [drillNode, setDrillNode] = useState<DrillNode>({ level: "month" });
  const [simPreset, setSimPreset] = useState<ChaseAction | null>(null);
  const [trustSub, setTrustSub] = useState<"trust" | "suppliers">("trust");
  const [globalQuery, setGlobalQuery] = useState("");
  const [mobileFilterOpen, setMobileFilterOpen] = useState(false);
  const [mobileMoreOpen, setMobileMoreOpen] = useState(false);
  const [presenterMode, setPresenterMode] = useState(false);
  const [tourStep, setTourStep] = useState(0);
  const [tourOpen, setTourOpen] = useState(() => {
    try {
      return typeof window !== "undefined" && !localStorage.getItem("destila-tour-seen");
    } catch {
      return false;
    }
  });

  // Reset stale drill-down day cleanly whenever month changes
  const effectiveDrillNode: DrillNode =
    drillNode.level === "day" && !drillNode.day.startsWith(`${month}-`)
      ? { level: "month" }
      : drillNode;

  const dashQuery = useQuery<DashboardResponse>({
    queryKey: ["dashboard", asOf, month],
    queryFn: () => api.getDashboard(asOf, month),
  });

  const prefetchTab = (t: TabKey) => {
    if (t === "chase") {
      void queryClient.prefetchQuery({
        queryKey: ["actions", asOf, month],
        queryFn: () => api.getActions(asOf, month),
      });
    } else if (t === "backtest") {
      void queryClient.prefetchQuery({
        queryKey: ["backtest", asOf],
        queryFn: () => api.getBacktest(asOf),
      });
    } else if (t === "trust") {
      void queryClient.prefetchQuery({
        queryKey: ["data-quality", asOf, month],
        queryFn: () => api.getDataQuality(asOf, month),
      });
      void queryClient.prefetchQuery({
        queryKey: ["suppliers", asOf, month],
        queryFn: () => api.getSuppliers(asOf, month),
      });
    } else if (t === "inbox") {
      void queryClient.prefetchQuery({
        queryKey: ["inbox", asOf, {}],
        queryFn: () => api.getInbox(asOf, {}),
      });
    } else if (t === "start_now") {
      void queryClient.prefetchQuery({
        queryKey: ["start-now", asOf, month],
        queryFn: () => api.getStartNow(asOf, month),
      });
    }
  };

  const handleGlobalSearch = (e: React.FormEvent) => {
    e.preventDefault();
    const raw = globalQuery.trim().toUpperCase();
    if (!raw) return;
    if (raw.startsWith("SO-")) {
      setDrillNode({ level: "order", soId: raw });
      setTab("drilldown");
    } else if (raw.startsWith("PO-")) {
      setDrillNode({ level: "po", poId: raw });
      setTab("drilldown");
    } else if (raw.startsWith("RM-")) {
      setDrillNode({ level: "material", rmCode: raw });
      setTab("drilldown");
    } else if (raw.startsWith("CH-") || raw.startsWith("HB-") || raw.startsWith("IC-")) {
      setDrillNode({ level: "product", fgCode: raw });
      setTab("drilldown");
    } else {
      // Fall back to Value Chain Inbox search (covers vendor names, customers, partial terms)
      setTab("inbox");
    }
    setMobileFilterOpen(false);
  };

  const handleSendToSim = (action: ChaseAction) => {
    setSimPreset(action);
    setTab("simulate");
  };

  const cycleTheme = () => {
    const order: ThemePref[] = ["light", "dark", "system"];
    const next = order[(order.indexOf(pref) + 1) % order.length];
    setPref(next);
  };

  const navItems: Array<{ key: TabKey; label: string }> = [
    { key: "overview", label: "Overview" },
    { key: "morning_brief", label: "Morning Brief" },
    { key: "drilldown", label: "Drill-Down" },
    { key: "chase", label: "What to Chase" },
    { key: "start_now", label: "Jan Start Now" },
    { key: "simulate", label: "What-If" },
    { key: "inbox", label: "Value Chain Inbox" },
    { key: "backtest", label: "Back-Test" },
    { key: "trust", label: "Data Trust & Suppliers" },
    { key: "about", label: "About" },
  ];

  return (
    <div className={`min-h-screen pb-20 md:pb-8 ${presenterMode ? "presenter-mode" : ""}`}>
      {/* Sticky Top Header */}
      <header
        className="sticky top-0 z-30 border-b backdrop-blur"
        style={{ backgroundColor: "var(--bg-canvas)", borderColor: "var(--border-hair)" }}
      >
        <div className="mx-auto flex max-w-screen-2xl items-center justify-between gap-2 px-3 xl:px-4 py-2.5">
          <div className="flex shrink-0 items-center gap-2">
            <span className="text-sm sm:text-base font-bold tracking-tight whitespace-nowrap">
              Destila <span style={{ color: "var(--accent)" }}>·</span> Factory Readiness
            </span>
          </div>

          {/* Desktop Single-Row Controls (>= 1280px) */}
          <div
            data-testid="desktop-header-controls"
            className="hidden xl:flex flex-nowrap items-center gap-1.5 text-xs shrink-0"
          >
            <form onSubmit={handleGlobalSearch} className="relative shrink-0">
              <Search
                className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2"
                style={{ color: "var(--text-muted)" }}
                aria-hidden="true"
              />
              <input
                type="search"
                value={globalQuery}
                onChange={(e) => setGlobalQuery(e.target.value)}
                placeholder="Search SO, PO, RM"
                aria-label="Global jump search"
                className="focus-ring surface-card min-h-[36px] w-44 rounded-lg pl-8 pr-2 py-1 text-xs font-mono"
              />
            </form>

            <label className="flex shrink-0 items-center gap-1">
              <span className="text-[11px] font-semibold uppercase whitespace-nowrap" style={{ color: "var(--text-muted)" }}>
                As of
              </span>
              <input
                type="date"
                aria-label="As of date"
                value={asOf}
                onChange={(e) => setAsOf(e.target.value)}
                className="focus-ring surface-card min-h-[36px] rounded-lg px-1.5 py-1 text-xs font-mono"
              />
            </label>

            <label className="flex shrink-0 items-center gap-1">
              <span className="text-[11px] font-semibold uppercase whitespace-nowrap" style={{ color: "var(--text-muted)" }}>
                Plan
              </span>
              <select
                aria-label="Plan month"
                value={month}
                onChange={(e) => setMonth(e.target.value)}
                className="focus-ring surface-card min-h-[36px] rounded-lg px-1.5 py-1 text-xs font-mono"
              >
                {(dashQuery.data?.available_months || ["2026-10", "2026-11", "2026-12", "2027-01"]).map((m) => (
                  <option key={m} value={m}>
                    {m} {m === "2027-01" ? "(Draft)" : ""}
                  </option>
                ))}
              </select>
            </label>

            <div className="flex shrink-0 items-center gap-1">
              <button
                type="button"
                onClick={() => setAsOfAndMonth("2026-11-01", "2026-11")}
                className="focus-ring surface-card min-h-[36px] whitespace-nowrap rounded-lg px-2 py-1 text-xs font-medium"
              >
                Nov 1
              </button>
              <button
                type="button"
                onClick={() => setAsOfAndMonth("2026-12-01", "2026-12")}
                className="focus-ring surface-card min-h-[36px] whitespace-nowrap rounded-lg px-2 py-1 text-xs font-medium"
              >
                Dec 1
              </button>
              <button
                type="button"
                onClick={() => setAsOfAndMonth("2026-12-15", "2026-12")}
                className="focus-ring surface-card min-h-[36px] whitespace-nowrap rounded-lg px-2 py-1 text-xs font-medium"
              >
                Dec 15
              </button>
            </div>

            <button
              type="button"
              onClick={() => setPresenterMode((p) => !p)}
              aria-pressed={presenterMode}
              aria-label="Presenter mode"
              title="Increase text size and hide secondary panels for screen sharing"
              className="focus-ring surface-card min-h-[36px] shrink-0 whitespace-nowrap inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-semibold"
              style={
                presenterMode
                  ? { backgroundColor: "var(--accent)", color: "#ffffff", borderColor: "var(--accent)" }
                  : undefined
              }
            >
              <Presentation className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{presenterMode ? "Presenting" : "Presenter"}</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setTourStep(0);
                setTourOpen(true);
              }}
              aria-label="Open 6-step tour"
              title="6-step guided tour"
              className="focus-ring surface-card min-h-[36px] shrink-0 whitespace-nowrap inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-semibold"
            >
              <HelpCircle className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Tour</span>
            </button>

            <button
              type="button"
              onClick={cycleTheme}
              aria-label={`Switch color theme (current: ${pref})`}
              title={`Theme: ${pref}`}
              className="focus-ring surface-card min-h-[36px] shrink-0 whitespace-nowrap inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-semibold capitalize"
            >
              {pref === "dark" ? <Moon className="h-3.5 w-3.5" /> : pref === "light" ? <Sun className="h-3.5 w-3.5" /> : <Monitor className="h-3.5 w-3.5" />}
              <span>{pref}</span>
            </button>
          </div>

          {/* Collapsed Header Menu Below 1280px */}
          <div className="flex xl:hidden items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => setMobileFilterOpen(true)}
              aria-label="Open date and plan filters"
              data-testid="collapsed-controls-btn"
              className="focus-ring surface-card min-h-[40px] inline-flex items-center gap-1 rounded-xl px-2 sm:px-3 py-1.5 text-[11px] sm:text-xs font-semibold whitespace-nowrap"
            >
              <SlidersHorizontal className="h-3.5 w-3.5 sm:h-4 sm:w-4" aria-hidden="true" />
              <span className="font-mono">{asOf.slice(5)} · {month}</span>
              <span className="hidden sm:inline">· Controls</span>
            </button>
            <button
              type="button"
              onClick={cycleTheme}
              aria-label={`Switch color theme (current: ${pref})`}
              className="focus-ring surface-card min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-xl"
            >
              {pref === "dark" ? <Moon className="h-4 w-4" /> : pref === "light" ? <Sun className="h-4 w-4" /> : <Monitor className="h-4 w-4" />}
            </button>
          </div>
        </div>

        {/* Desktop Tab Bar */}
        <nav aria-label="Main sections" className="mx-auto hidden md:flex max-w-screen-2xl gap-1 overflow-x-auto px-4 pb-2">
          {navItems.map((n) => (
            <button
              key={n.key}
              type="button"
              onMouseEnter={() => prefetchTab(n.key)}
              onClick={() => setTab(n.key)}
              className="focus-ring flex items-center gap-1.5 whitespace-nowrap rounded-lg px-3 py-1.5 text-sm font-semibold transition min-h-[38px]"
              style={
                tab === n.key
                  ? { backgroundColor: "var(--bg-hero)", color: "var(--text-hero)" }
                  : { color: "var(--text-ink)" }
              }
            >
              {n.label}
            </button>
          ))}
        </nav>
      </header>

      {/* Collapsed Controls Sheet (< 1280px) */}
      {mobileFilterOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end xl:items-center xl:justify-center bg-black/50 xl:hidden"
          onClick={() => setMobileFilterOpen(false)}
        >
          <div
            className="surface-card w-full max-w-lg rounded-t-2xl md:rounded-2xl p-5 space-y-4 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold">Controls, Date &amp; Plan</h2>
              <button
                type="button"
                onClick={() => setMobileFilterOpen(false)}
                aria-label="Close filters"
                className="focus-ring min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <form onSubmit={handleGlobalSearch} className="flex gap-2">
              <input
                type="search"
                value={globalQuery}
                onChange={(e) => setGlobalQuery(e.target.value)}
                placeholder="Search SO, PO, RM"
                className="focus-ring surface-subtle flex-1 min-h-[44px] rounded-xl px-3 text-sm font-mono"
              />
              <button
                type="submit"
                className="focus-ring min-h-[44px] rounded-xl px-4 text-sm font-semibold text-white"
                style={{ backgroundColor: "var(--accent)" }}
              >
                Go
              </button>
            </form>
            <div className="grid grid-cols-2 gap-3">
              <label className="text-xs font-semibold">
                As of date
                <input
                  type="date"
                  value={asOf}
                  onChange={(e) => setAsOf(e.target.value)}
                  className="focus-ring surface-subtle mt-1 w-full min-h-[44px] rounded-xl px-2.5 text-sm font-mono"
                />
              </label>
              <label className="text-xs font-semibold">
                Plan month
                <select
                  value={month}
                  onChange={(e) => setMonth(e.target.value)}
                  className="focus-ring surface-subtle mt-1 w-full min-h-[44px] rounded-xl px-2.5 text-sm font-mono"
                >
                  {(dashQuery.data?.available_months || ["2026-10", "2026-11", "2026-12", "2027-01"]).map((m) => (
                    <option key={m} value={m}>{m}</option>
                  ))}
                </select>
              </label>
            </div>
            <div className="grid grid-cols-3 gap-2">
              <button
                type="button"
                onClick={() => {
                  setAsOfAndMonth("2026-11-01", "2026-11");
                  setMobileFilterOpen(false);
                }}
                className="surface-subtle min-h-[44px] rounded-xl text-xs font-semibold"
              >
                Nov 1
              </button>
              <button
                type="button"
                onClick={() => {
                  setAsOfAndMonth("2026-12-01", "2026-12");
                  setMobileFilterOpen(false);
                }}
                className="surface-subtle min-h-[44px] rounded-xl text-xs font-semibold"
              >
                Dec 1
              </button>
              <button
                type="button"
                onClick={() => {
                  setAsOfAndMonth("2026-12-15", "2026-12");
                  setMobileFilterOpen(false);
                }}
                className="min-h-[44px] rounded-xl text-xs font-semibold text-white"
                style={{ backgroundColor: "var(--accent)" }}
              >
                Today (Dec 15)
              </button>
            </div>
            <div className="grid grid-cols-2 gap-2 pt-1 border-t" style={{ borderColor: "var(--border-hair)" }}>
              <button
                type="button"
                onClick={() => {
                  setPresenterMode((p) => !p);
                  setMobileFilterOpen(false);
                }}
                className="surface-subtle min-h-[44px] rounded-xl text-xs font-semibold inline-flex items-center justify-center gap-1.5"
              >
                <Presentation className="h-4 w-4" aria-hidden="true" />
                <span>{presenterMode ? "Exit Presenter" : "Presenter Mode"}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setMobileFilterOpen(false);
                  setTourStep(0);
                  setTourOpen(true);
                }}
                className="surface-subtle min-h-[44px] rounded-xl text-xs font-semibold inline-flex items-center justify-center gap-1.5"
              >
                <HelpCircle className="h-4 w-4" aria-hidden="true" />
                <span>6-Step Tour</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Main Content */}
      <main className="mx-auto max-w-screen-2xl px-4 py-5">
        <ErrorBoundary>
          {dashQuery.isLoading && !dashQuery.data && (
            <div className="space-y-4">
              <SkeletonCards count={3} />
              <SkeletonTable rows={6} />
            </div>
          )}

          {dashQuery.isError && (
            <ErrorRetryCard
              title="Could not load factory readiness dashboard"
              error={dashQuery.error}
              onRetry={() => void dashQuery.refetch()}
            />
          )}

          {dashQuery.data && (
            <Suspense
              fallback={
                <div className="space-y-4">
                  <SkeletonCards count={3} />
                  <SkeletonTable rows={6} />
                </div>
              }
            >
              {tab === "overview" && (
                <OverviewView
                  data={dashQuery.data}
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
                  onGoBacktest={() => setTab("backtest")}
                />
              )}

              {tab === "morning_brief" && (
                <MorningBriefView
                  dashboard={dashQuery.data}
                  onInspectOrder={(soId) => {
                    setDrillNode({ level: "order", soId });
                    setTab("drilldown");
                  }}
                  onGoChase={() => setTab("chase")}
                />
              )}

              {tab === "drilldown" && (
                <DrilldownView
                  asOf={asOf}
                  month={month}
                  dashboard={dashQuery.data}
                  node={effectiveDrillNode}
                  onNavigate={(n) => setDrillNode(n)}
                />
              )}

              {tab === "chase" && (
                <ChaseListView
                  asOf={asOf}
                  month={month}
                  expectedPct={dashQuery.data.metrics.expected_pct}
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

              {tab === "start_now" && (
                <StartNowView
                  asOf={asOf}
                  month={month}
                  onUseJanDefaults={() => setAsOfAndMonth("2026-12-15", "2027-01")}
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
                  key={simPreset ? `${simPreset.action_type}:${simPreset.target_key}` : "default"}
                  asOf={asOf}
                  month={month}
                  dashboard={dashQuery.data}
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

              {tab === "about" && (
                <AboutView
                  onNavigateTab={(t) => setTab(t)}
                  onStartTour={() => setTourOpen(true)}
                />
              )}
            </Suspense>
          )}
        </ErrorBoundary>
      </main>

      {/* Mobile Bottom Tab Bar (Overview, Chase, Inbox, More) */}
      <nav
        aria-label="Mobile navigation"
        className="mobile-bottom-nav fixed bottom-0 left-0 right-0 z-40 grid grid-cols-4 border-t md:hidden"
        style={{ backgroundColor: "var(--bg-surface)", borderColor: "var(--border-hair)" }}
      >
        {(
          [
            { key: "overview", label: "Overview" },
            { key: "chase", label: "Chase" },
            { key: "inbox", label: "Inbox" },
          ] as Array<{ key: TabKey; label: string }>
        ).map((item) => (
          <button
            key={item.key}
            type="button"
            onClick={() => {
              setMobileMoreOpen(false);
              setTab(item.key);
            }}
            className="focus-ring min-h-[52px] text-xs font-semibold flex items-center justify-center"
            style={{ color: tab === item.key ? "var(--accent-text)" : "var(--text-muted)" }}
          >
            {item.label}
          </button>
        ))}
        <button
          type="button"
          onClick={() => setMobileMoreOpen((m) => !m)}
          className="focus-ring min-h-[52px] text-xs font-semibold flex items-center justify-center"
          style={{
            color: ["morning_brief", "drilldown", "start_now", "simulate", "backtest", "trust", "about"].includes(tab)
              ? "var(--accent-text)"
              : "var(--text-muted)",
          }}
        >
          More
        </button>
      </nav>

      {/* Mobile "More" Drawer */}
      {mobileMoreOpen && (
        <div className="fixed inset-0 z-50 flex items-end bg-black/50 md:hidden" onClick={() => setMobileMoreOpen(false)}>
          <div
            className="surface-card w-full rounded-t-2xl p-5 space-y-2 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="text-xs font-bold uppercase mb-2" style={{ color: "var(--text-muted)" }}>
              More Views
            </div>
            {(
              [
                { key: "morning_brief", label: "Morning Brief (CEO One-Pager)" },
                { key: "drilldown", label: "Drill-Down (Day / Order / Part / PO)" },
                { key: "start_now", label: "Jan Start Now (Procurement Lead Times)" },
                { key: "simulate", label: "What-If Simulator" },
                { key: "backtest", label: "Back-Test & Calibration" },
                { key: "trust", label: "Data Trust & Suppliers" },
                { key: "about", label: "About This Build & Requirements" },
              ] as Array<{ key: TabKey; label: string }>
            ).map((item) => (
              <button
                key={item.key}
                type="button"
                onClick={() => {
                  setTab(item.key);
                  setMobileMoreOpen(false);
                }}
                className="focus-ring surface-subtle w-full min-h-[48px] rounded-xl px-4 text-left text-sm font-semibold"
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>
      )}

      {tourOpen && (
        <GuidedTourModal
          stepIndex={tourStep}
          onStepChange={setTourStep}
          onClose={() => {
            try {
              localStorage.setItem("destila-tour-seen", "1");
            } catch {
              // ignore storage errors
            }
            setTourOpen(false);
          }}
          onGoTab={(t) => setTab(t)}
        />
      )}
    </div>
  );
}

export default App;
