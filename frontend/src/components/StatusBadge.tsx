import { statusMeta } from "../utils/format";

export function StatusBadge({
  pct,
  blocker,
  planned,
  expected,
  labelOverride,
}: {
  pct?: number | null;
  blocker?: string;
  planned?: number;
  expected?: number;
  labelOverride?: string;
}) {
  const m = statusMeta(pct, blocker, planned, expected);
  return (
    <span
      className="inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-sm font-semibold whitespace-nowrap tabular-nums"
      style={m.style}
    >
      <span aria-hidden="true" className="font-bold">
        {m.icon}
      </span>
      {labelOverride ?? m.badgeText}
    </span>
  );
}
