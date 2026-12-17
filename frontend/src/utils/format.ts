/**
 * Single INR money formatter used across the entire app:
 * - >= 1 Cr (10,000,000): "Rs X.XX Cr"
 * - >= 1 L (100,000) and < 1 Cr: "Rs X.X L"
 * - < 1 L: "Rs X,XXX" (Indian grouping)
 */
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

export function plainActionType(actionType: string): string {
  if (actionType === "Clear IQC") return "Clear quality check";
  return actionType;
}

export function fmtActionId(actionId: string): string {
  const [kind, ...rest] = actionId.split(":");
  const key = rest.join(":");
  const labels: Record<string, string> = {
    CHASE_VENDOR: "Chase supplier",
    APPROVE_PO: "Approve PO",
    CLEAR_IQC: "Clear quality check",
    APPROVE_BOM: "Approve BOM",
    RAISE_PO: "Raise PO",
  };
  const label = labels[kind] ?? kind.replaceAll("_", " ").toLowerCase();
  return key ? `${label} · ${key}` : label;
}

export interface StatusDisplay {
  kind: "ready" | "partial" | "risk" | "blocked" | "unknown";
  label: string;
  badgeText: string;
  icon: string;
  style: {
    color: string;
    backgroundColor: string;
    borderColor: string;
  };
}

const SHORT_BLOCKER_PREFIXES = [
  "Short on",
  "PO ",
  "Partly",
  "In quality",
  "Received",
  "Missed",
  "Material",
];

/**
 * Single source of truth for status badges across all screens.
 * Thresholds:
 * - Unknown: pct is null/undefined
 * - Blocked: BOM not approved, Cancelled SO in plan, or pct < 40%
 * - Ready: pct >= 80% AND not short (expected >= planned - 0.5) AND blocker is Ready/Completed
 * - Partial: pct >= 80% but still partially short (never falsely labeled Ready)
 * - At Risk: 40% <= pct < 80%
 */
export function statusMeta(
  pct: number | null | undefined,
  blocker?: string,
  plannedUnits?: number,
  expectedUnits?: number
): StatusDisplay {
  if (pct === null || pct === undefined || Number.isNaN(pct)) {
    return {
      kind: "unknown",
      label: "Unknown",
      badgeText: "Unknown",
      icon: "?",
      style: {
        color: "var(--text-muted)",
        backgroundColor: "var(--bg-surface-2)",
        borderColor: "var(--border-hair)",
      },
    };
  }

  const pctStr = `${Math.round(pct)}%`;

  if (blocker === "BOM not approved" || blocker === "Cancelled SO in plan") {
    return {
      kind: "blocked",
      label: "Blocked",
      badgeText: `Blocked · ${pctStr}`,
      icon: "!",
      style: {
        color: "var(--danger)",
        backgroundColor: "var(--danger-bg)",
        borderColor: "var(--danger-border)",
      },
    };
  }

  const hasShortBlocker =
    !!blocker && SHORT_BLOCKER_PREFIXES.some((p) => blocker.startsWith(p));
  const isActuallyShort =
    plannedUnits !== undefined &&
    expectedUnits !== undefined &&
    expectedUnits < plannedUnits - 0.5;

  if (pct >= 80 && !hasShortBlocker && !isActuallyShort) {
    return {
      kind: "ready",
      label: "Ready",
      badgeText: `Ready · ${pctStr}`,
      icon: "✓",
      style: {
        color: "var(--ok)",
        backgroundColor: "var(--ok-bg)",
        borderColor: "var(--ok-border)",
      },
    };
  }

  if (pct >= 80) {
    return {
      kind: "partial",
      label: "Partial",
      badgeText: `Partial · ${pctStr}`,
      icon: "~",
      style: {
        color: "var(--warn)",
        backgroundColor: "var(--warn-bg)",
        borderColor: "var(--warn-border)",
      },
    };
  }

  if (pct >= 40) {
    return {
      kind: "risk",
      label: "At Risk",
      badgeText: `At Risk · ${pctStr}`,
      icon: "!",
      style: {
        color: "var(--warn)",
        backgroundColor: "var(--warn-bg)",
        borderColor: "var(--warn-border)",
      },
    };
  }

  return {
    kind: "blocked",
    label: "Short",
    badgeText: `Short · ${pctStr}`,
    icon: "×",
    style: {
      color: "var(--danger)",
      backgroundColor: "var(--danger-bg)",
      borderColor: "var(--danger-border)",
    },
  };
}

export function downloadCsv(filename: string, headers: string[], rows: Array<Array<string | number | null | undefined>>) {
  const esc = (v: string | number | null | undefined) => {
    const s = v === null || v === undefined ? "" : String(v);
    return s.includes(",") || s.includes('"') || s.includes("\n")
      ? `"${s.replace(/"/g, '""')}"`
      : s;
  };
  const lines = [headers.map(esc).join(",")];
  for (const r of rows) lines.push(r.map(esc).join(","));
  const blob = new Blob([lines.join("\n")], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}
