import { statusMeta } from "../utils/format";

export function StatusBadge({
  pct,
  blocker,
  labelOverride,
}: {
  pct?: number | null;
  blocker?: string;
  labelOverride?: string;
}) {
  const m = statusMeta(pct, blocker);
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-semibold ${m.cls}`}
    >
      <span
        className={`h-1.5 w-1.5 rounded-full ${
          m.label === "Ready"
            ? "bg-emerald-600"
            : m.label === "At Risk"
            ? "bg-amber-600"
            : m.label === "Unknown"
            ? "bg-slate-500"
            : "bg-red-600"
        }`}
      />
      {labelOverride ?? m.label}
    </span>
  );
}
