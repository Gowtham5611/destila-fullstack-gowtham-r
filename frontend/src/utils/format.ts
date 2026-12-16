export function fmtInr(val: number | null | undefined): string {
  if (val === null || val === undefined || Number.isNaN(val)) return "Unknown";
  const abs = Math.abs(val);
  const sign = val < 0 ? "-" : "";
  if (abs >= 1e7) return `${sign}Rs ${(abs / 1e7).toFixed(2)} Cr`;
  if (abs >= 1e5) return `${sign}Rs ${(abs / 1e5).toFixed(1)} L`;
  return `${sign}Rs ${Math.round(abs).toLocaleString("en-IN")}`;
}

export function fmtUnits(val: number | null | undefined): string {
  if (val === null || val === undefined || Number.isNaN(val)) return "Unknown";
  return Math.round(val).toLocaleString("en-IN");
}

export function fmtPct(val: number | null | undefined): string {
  if (val === null || val === undefined || Number.isNaN(val)) return "Unknown";
  return `${val.toFixed(1)}%`;
}

export function statusMeta(pct: number | null | undefined, blocker?: string) {
  if (pct === null || pct === undefined) {
    return { label: "Unknown", cls: "bg-slate-100 text-slate-800 border-slate-300" };
  }
  if (blocker === "BOM not approved" || blocker === "Cancelled SO in plan") {
    return { label: "Blocked", cls: "bg-red-50 text-red-800 border-red-300" };
  }
  if (pct >= 80) {
    return { label: "Ready", cls: "bg-emerald-50 text-emerald-800 border-emerald-300" };
  }
  if (pct >= 40) {
    return { label: "At Risk", cls: "bg-amber-50 text-amber-900 border-amber-300" };
  }
  return { label: "Short / Blocked", cls: "bg-red-50 text-red-800 border-red-300" };
}
