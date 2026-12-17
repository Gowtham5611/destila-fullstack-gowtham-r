import { useEffect, useState } from "react";

export type ThemePref = "light" | "dark" | "system";
export type ResolvedTheme = "light" | "dark";

function resolveTheme(pref: ThemePref): ResolvedTheme {
  if (pref === "light" || pref === "dark") return pref;
  if (typeof window !== "undefined" && window.matchMedia) {
    return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
  }
  return "light";
}

export function useTheme() {
  const [pref, setPref] = useState<ThemePref>(() => {
    if (typeof window === "undefined") return "system";
    const saved = window.localStorage.getItem("destila_theme");
    return saved === "light" || saved === "dark" || saved === "system" ? saved : "system";
  });

  const [resolved, setResolved] = useState<ResolvedTheme>(() => resolveTheme(pref));

  useEffect(() => {
    const apply = (nextPref: ThemePref) => {
      const r = resolveTheme(nextPref);
      setResolved(r);
      document.documentElement.dataset.theme = r;
      document.documentElement.dataset.themePref = nextPref;
    };
    apply(pref);
    try {
      window.localStorage.setItem("destila_theme", pref);
    } catch {
      // ignore storage errors
    }
    if (pref === "system" && window.matchMedia) {
      const mq = window.matchMedia("(prefers-color-scheme: dark)");
      const listener = () => apply("system");
      mq.addEventListener("change", listener);
      return () => mq.removeEventListener("change", listener);
    }
    return undefined;
  }, [pref]);

  return { pref, resolved, setPref };
}
