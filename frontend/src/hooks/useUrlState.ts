import { useCallback, useEffect, useState } from "react";

export type TabKey =
  | "overview"
  | "morning_brief"
  | "drilldown"
  | "chase"
  | "start_now"
  | "simulate"
  | "inbox"
  | "backtest"
  | "trust"
  | "about";

const VALID_TABS = new Set<TabKey>([
  "overview",
  "morning_brief",
  "drilldown",
  "chase",
  "start_now",
  "simulate",
  "inbox",
  "backtest",
  "trust",
  "about",
]);

function readFromUrl(): { asOf: string; month: string; tab: TabKey } {
  if (typeof window === "undefined") {
    return { asOf: "2026-12-15", month: "2026-12", tab: "overview" };
  }
  const sp = new URLSearchParams(window.location.search);
  const asOf = sp.get("as_of") || "2026-12-15";
  const month = sp.get("plan") || sp.get("month") || "2026-12";
  const rawTab = (sp.get("tab") || "overview") as TabKey;
  const tab = VALID_TABS.has(rawTab) ? rawTab : "overview";
  return { asOf, month, tab };
}

export function useUrlState() {
  const [state, setState] = useState(readFromUrl);

  useEffect(() => {
    const onPop = () => setState(readFromUrl());
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  const update = useCallback(
    (patch: Partial<{ asOf: string; month: string; tab: TabKey }>) => {
      setState((prev) => {
        const next = { ...prev, ...patch };
        if (typeof window !== "undefined") {
          const sp = new URLSearchParams(window.location.search);
          sp.set("as_of", next.asOf);
          sp.set("plan", next.month);
          sp.set("tab", next.tab);
          sp.delete("month");
          const newUrl = `${window.location.pathname}?${sp.toString()}`;
          window.history.replaceState(null, "", newUrl);
        }
        return next;
      });
    },
    []
  );

  return {
    asOf: state.asOf,
    month: state.month,
    tab: state.tab,
    setAsOf: (asOf: string) => update({ asOf }),
    setMonth: (month: string) => update({ month }),
    setAsOfAndMonth: (asOf: string, month: string) => update({ asOf, month }),
    setTab: (tab: TabKey) => update({ tab }),
  };
}
