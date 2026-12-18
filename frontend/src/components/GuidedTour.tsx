import type { TabKey } from "../hooks/useUrlState";

interface TourStep {
  title: string;
  tab: TabKey;
  tabLabel: string;
  description: string;
}

const TOUR_STEPS: TourStep[] = [
  {
    title: "1. Headline Readiness Score",
    tab: "overview",
    tabLabel: "Overview",
    description:
      "Start here every morning: see physical stock buildability today, expected on-time readiness by build date, the likely range, and customer INR at risk.",
  },
  {
    title: "2. What to Chase First",
    tab: "chase",
    tabLabel: "What to Chase",
    description:
      "Ranked list of single-blocker fixes (approve PO, chase supplier, clear quality check, approve BOM, raise PO) ordered by customer value unlocked, urgency, and recoverability.",
  },
  {
    title: "3. Root-Cause Drill-Down",
    tab: "drilldown",
    tabLabel: "Drill-Down",
    description:
      "Click from Month to Day, Order, Product, Part, Purchase Order, and Supplier in one breadcrumb trail—every row explains its bottleneck in plain words.",
  },
  {
    title: "4. What-If Simulator",
    tab: "simulate",
    tabLabel: "What-If",
    description:
      "Move PO dates, mark arrivals, simulate quality rejects, or add emergency stock. No-change runs always equal the baseline.",
  },
  {
    title: "5. Value Chain Inbox (CEO & Buyer Views)",
    tab: "inbox",
    tabLabel: "Value Chain Inbox",
    description:
      "Explore all 518 alerts across Customer -> Sales Order -> Product -> Part -> 7 supply stages with deduplicated exposure and exportable queues.",
  },
  {
    title: "6. Historical Accuracy & Data Trust",
    tab: "backtest",
    tabLabel: "Back-Test",
    description:
      "Compare Nov 1 and Dec 1 predictions against real builds using strict pre-cutoff data only, alongside audited data-quality notes.",
  },
];

interface Props {
  stepIndex: number;
  onStepChange: (nextIdx: number) => void;
  onClose: () => void;
  onGoTab: (tab: TabKey) => void;
}

export function GuidedTourModal({ stepIndex, onStepChange, onClose, onGoTab }: Props) {
  const step = TOUR_STEPS[stepIndex] || TOUR_STEPS[0];

  const jump = (idx: number) => {
    onStepChange(idx);
    onGoTab(TOUR_STEPS[idx].tab);
  };

  return (
    <div
      role="dialog"
      aria-label="6-step guided tour"
      className="fixed bottom-4 right-4 z-50 w-[92vw] max-w-md rounded-2xl border p-5 shadow-2xl no-print"
      style={{ backgroundColor: "var(--bg-surface)", borderColor: "var(--accent)", color: "var(--text-ink)" }}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-bold uppercase tracking-wider" style={{ color: "var(--accent-text)" }}>
          Guided Tour · Step {stepIndex + 1} of {TOUR_STEPS.length}
        </span>
        <button
          type="button"
          onClick={onClose}
          className="focus-ring rounded-lg px-2 py-1 text-sm font-semibold"
          style={{ color: "var(--text-muted)" }}
        >
          Close ✕
        </button>
      </div>
      <h2 className="mt-2 text-lg font-bold">{step.title}</h2>
      <p className="mt-1.5 text-sm" style={{ color: "var(--text-muted)" }}>
        {step.description}
      </p>
      <div className="mt-4 flex items-center justify-between gap-2">
        <button
          type="button"
          disabled={stepIndex === 0}
          onClick={() => jump(stepIndex - 1)}
          className="focus-ring rounded-xl border px-3 py-1.5 text-sm font-semibold disabled:opacity-40"
          style={{ borderColor: "var(--border-hair)" }}
        >
          ← Back
        </button>
        <div className="flex items-center gap-1.5">
          {TOUR_STEPS.map((s, idx) => (
            <button
              key={s.title}
              type="button"
              aria-label={`Jump to step ${idx + 1}`}
              onClick={() => jump(idx)}
              className="h-2.5 w-2.5 rounded-full transition"
              style={{ backgroundColor: idx === stepIndex ? "var(--accent)" : "var(--border-hair)" }}
            />
          ))}
        </div>
        {stepIndex < TOUR_STEPS.length - 1 ? (
          <button
            type="button"
            onClick={() => jump(stepIndex + 1)}
            className="focus-ring rounded-xl px-3.5 py-1.5 text-sm font-semibold text-white"
            style={{ backgroundColor: "var(--accent)" }}
          >
            Next: {TOUR_STEPS[stepIndex + 1].tabLabel} →
          </button>
        ) : (
          <button
            type="button"
            onClick={onClose}
            className="focus-ring rounded-xl px-3.5 py-1.5 text-sm font-semibold text-white"
            style={{ backgroundColor: "var(--ok)" }}
          >
            Finish Tour ✓
          </button>
        )}
      </div>
    </div>
  );
}
