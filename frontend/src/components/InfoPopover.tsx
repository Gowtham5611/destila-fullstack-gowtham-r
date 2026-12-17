import { useState } from "react";
import { HelpCircle } from "lucide-react";

export function InfoPopover({
  label,
  explanation,
  darkSurface = false,
}: {
  label: string;
  explanation: string;
  darkSurface?: boolean;
}) {
  const [open, setOpen] = useState(false);

  return (
    <div className="relative inline-block">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-label={`How is ${label} calculated?`}
        className="focus-ring inline-flex items-center gap-1 rounded-md px-1.5 py-1 text-xs font-medium underline-offset-2 hover:underline min-h-[32px]"
        style={{
          color: darkSurface ? "var(--text-hero-muted)" : "var(--text-muted)",
        }}
      >
        <HelpCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        <span>How is this calculated?</span>
      </button>
      {open && (
        <div
          role="dialog"
          aria-label={label}
          className="surface-card absolute left-0 top-full z-40 mt-1.5 w-72 rounded-xl p-3.5 text-xs leading-relaxed shadow-lg"
        >
          <div className="flex items-center justify-between gap-2 mb-1">
            <strong className="text-sm">{label}</strong>
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="focus-ring rounded px-1.5 py-0.5 text-xs font-semibold"
              style={{ color: "var(--accent-text)" }}
            >
              Close
            </button>
          </div>
          <p style={{ color: "var(--text-muted)" }}>{explanation}</p>
        </div>
      )}
    </div>
  );
}
