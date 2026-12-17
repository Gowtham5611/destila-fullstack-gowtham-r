import React from "react";

export function SkeletonCards({ count = 3 }: { count?: number }) {
  return (
    <div className="grid grid-cols-1 gap-4 md:grid-cols-3 animate-pulse" aria-busy="true">
      {Array.from({ length: count }).map((_, i) => (
        <div key={i} className="surface-card rounded-2xl p-5 space-y-3">
          <div className="h-3 w-2/3 rounded surface-subtle" />
          <div className="h-8 w-1/2 rounded surface-subtle" />
          <div className="h-3 w-3/4 rounded surface-subtle" />
        </div>
      ))}
    </div>
  );
}

export function SkeletonTable({ rows = 6 }: { rows?: number }) {
  return (
    <div className="surface-card rounded-2xl p-5 space-y-3 animate-pulse" aria-busy="true">
      <div className="h-5 w-48 rounded surface-subtle" />
      <div className="space-y-2.5 pt-2">
        {Array.from({ length: rows }).map((_, i) => (
          <div key={i} className="h-9 w-full rounded surface-subtle" />
        ))}
      </div>
    </div>
  );
}

export function ErrorRetryCard({
  title = "Unable to load data",
  error,
  onRetry,
}: {
  title?: string;
  error: unknown;
  onRetry: () => void;
}) {
  const msg = error instanceof Error ? error.message : String(error || "Unknown error");
  return (
    <div
      role="alert"
      className="rounded-2xl border p-6 space-y-3"
      style={{
        backgroundColor: "var(--danger-bg)",
        borderColor: "var(--danger-border)",
        color: "var(--danger)",
      }}
    >
      <div className="text-base font-semibold">{title}</div>
      <p className="text-sm">{msg}</p>
      <button
        type="button"
        onClick={onRetry}
        className="focus-ring min-h-[44px] rounded-xl px-4 py-2 text-sm font-semibold text-white"
        style={{ backgroundColor: "var(--accent)" }}
      >
        Retry
      </button>
    </div>
  );
}

export function EmptyStateCard({
  title,
  body,
}: {
  title: string;
  body: string;
}) {
  return (
    <div className="surface-card rounded-2xl p-8 text-center space-y-1.5">
      <div className="text-base font-semibold">{title}</div>
      <p className="text-sm" style={{ color: "var(--text-muted)" }}>
        {body}
      </p>
    </div>
  );
}

interface BoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  BoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: "" };
  }

  static getDerivedStateFromError(err: Error): BoundaryState {
    return { hasError: true, message: err?.message || "Unexpected rendering error" };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="mx-auto max-w-2xl p-6">
          <ErrorRetryCard
            title="Something went wrong displaying this view"
            error={this.state.message}
            onRetry={() => this.setState({ hasError: false, message: "" })}
          />
        </div>
      );
    }
    return this.props.children;
  }
}
