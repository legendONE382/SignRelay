import type { ReactNode } from "react";

/**
 * SignRelay mark: two opposing arcs (customer ↔ agent) with the message held
 * between them. Single colour, legible down to 16px, no gradients.
 */
export function Logo({ size = 28, className = "" }: { size?: number; className?: string }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      role="img"
      aria-label="SignRelay"
      className={className}
      fill="none"
    >
      <path
        d="M11 6 A11 11 0 0 0 11 26"
        stroke="currentColor"
        strokeWidth="3"
        strokeLinecap="round"
      />
      <path
        d="M21 6 A11 11 0 0 1 21 26"
        stroke="currentColor"
        strokeWidth="3"
        strokeLinecap="round"
      />
      <circle cx="16" cy="16" r="3.4" fill="currentColor" />
    </svg>
  );
}

export function Wordmark({
  size = 28,
  className = "",
  dark = false,
}: {
  size?: number;
  className?: string;
  dark?: boolean;
}) {
  return (
    <span
      className={`inline-flex items-center gap-2.5 font-semibold tracking-[-0.02em] ${
        dark ? "text-white" : "text-ink"
      } ${className}`}
      style={{ fontSize: size * 0.66 }}
    >
      <Logo size={size} className={dark ? "text-signal" : "text-signal"} />
      SignRelay
    </span>
  );
}

export function StatusPill({ status, label }: { status: string; label: string }) {
  const tone =
    status === "resolved"
      ? "pill-green"
      : status === "waiting_for_agent"
        ? "pill-amber"
        : status === "waiting_for_customer"
          ? "pill-signal"
          : status === "failed"
            ? "pill-red"
            : status === "awaiting_review"
              ? "pill-signal"
              : status === "processing"
                ? "pill-teal"
                : "pill-muted";
  return (
    <span className={`pill ${tone}`}>
      <span className="pill-dot" aria-hidden="true" />
      {label}
    </span>
  );
}

export function Eyebrow({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <p className={`eyebrow text-muted ${className}`}>{children}</p>;
}

/** Honest, always-visible statement of which translation mode is active. */
export function ModeFlag({
  mode,
  label,
  reason,
  compact = false,
}: {
  mode: "iris" | "demo";
  label: string;
  reason: string;
  compact?: boolean;
}) {
  const iris = mode === "iris";
  return (
    <span
      className={`pill ${iris ? "pill-teal" : "pill-amber"}`}
      title={reason}
      style={{ textTransform: "none", letterSpacing: "0.02em" }}
    >
      <span className="pill-dot" aria-hidden="true" />
      {iris ? "Live IRIS 5" : "Demo mode"}
      {compact ? null : (
        <span className="font-normal normal-case tracking-normal opacity-80">· {label}</span>
      )}
    </span>
  );
}

export function Notice({
  tone = "muted",
  title,
  children,
  icon,
}: {
  tone?: "muted" | "amber" | "red" | "green" | "signal";
  title?: string;
  children: ReactNode;
  icon?: ReactNode;
}) {
  const map = {
    muted: "bg-paper-2 border-line text-ink",
    amber: "bg-amber-soft border-[#eeddbb] text-amber",
    red: "bg-red-soft border-[#f3cfcb] text-red",
    green: "bg-green-soft border-[#c9e2d1] text-green",
    signal: "bg-signal-soft border-[#cfdafc] text-signal-dark",
  } as const;
  return (
    <div
      className={`flex gap-3 rounded-[10px] border px-4 py-3 text-sm leading-relaxed ${map[tone]}`}
      role="status"
    >
      {icon ? <span className="mt-0.5 shrink-0">{icon}</span> : null}
      <div>
        {title ? <p className="font-semibold">{title}</p> : null}
        <div className={title ? "mt-1 opacity-95" : ""}>{children}</div>
      </div>
    </div>
  );
}
