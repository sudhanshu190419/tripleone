"use client";

import { useEffect, useRef, useState } from "react";

/* ─── Page header ─────────────────────────────────────────────────────────── */

export function PageHeader({
  title,
  description,
  actions,
}: {
  title: string;
  description?: React.ReactNode;
  actions?: React.ReactNode;
}) {
  return (
    <div className="mb-6 flex flex-col gap-3 border-b border-neutral-200 pb-4 sm:flex-row sm:items-start sm:justify-between">
      <div className="min-w-0">
        <h1 className="text-xl font-semibold tracking-[-0.01em] text-neutral-900">
          {title}
        </h1>
        {description && (
          <div className="mt-1 text-sm text-neutral-600">{description}</div>
        )}
      </div>
      {actions && (
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          {actions}
        </div>
      )}
    </div>
  );
}

/* ─── Status badge ────────────────────────────────────────────────────────── */

type BadgeTone = "positive" | "warning" | "negative" | "neutral";

const badgeTones: Record<BadgeTone, string> = {
  positive: "border-emerald-200 bg-emerald-50 text-emerald-800",
  warning: "border-amber-200 bg-amber-50 text-amber-900",
  negative: "border-rose-200 bg-rose-50 text-rose-800",
  neutral: "border-neutral-200 bg-neutral-50 text-neutral-700",
};

export function StatusBadge({
  tone = "neutral",
  children,
}: {
  tone?: BadgeTone;
  children: React.ReactNode;
}) {
  return (
    <span
      className={`inline-flex items-center gap-1 whitespace-nowrap rounded border px-1.5 py-0.5 text-[11px] font-medium ${badgeTones[tone]}`}
    >
      {children}
    </span>
  );
}

/* ─── Button styles ───────────────────────────────────────────────────────── */

export const buttonBase =
  "inline-flex items-center justify-center gap-1.5 rounded-md px-3 py-2 text-sm font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-neutral-900";

export const primaryButton = `${buttonBase} bg-neutral-900 text-white hover:bg-neutral-800`;
export const secondaryButton = `${buttonBase} border border-neutral-300 bg-white text-neutral-800 hover:bg-neutral-50`;
export const dangerButton = `${buttonBase} border border-rose-300 bg-white text-rose-700 hover:bg-rose-50`;

/* ─── Two-step destructive action ─────────────────────────────────────────── */

/**
 * Replaces `window.confirm()`: the first click arms the button, the second
 * commits, and it disarms on its own after a few seconds or when it loses
 * focus. No browser dialog, no accidental deletes.
 */
export function ConfirmButton({
  onConfirm,
  label = "Delete",
  confirmLabel = "Confirm delete",
  pendingLabel = "Deleting…",
  className = dangerButton,
  disabled = false,
}: {
  onConfirm: () => void | Promise<void>;
  label?: string;
  confirmLabel?: string;
  pendingLabel?: string;
  className?: string;
  disabled?: boolean;
}) {
  const [armed, setArmed] = useState(false);
  const [pending, setPending] = useState(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  const disarm = () => {
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = null;
    setArmed(false);
  };

  return (
    <button
      type="button"
      disabled={disabled || pending}
      aria-live="polite"
      onClick={async () => {
        if (!armed) {
          setArmed(true);
          timerRef.current = setTimeout(() => setArmed(false), 5000);
          return;
        }

        disarm();
        setPending(true);
        try {
          await onConfirm();
        } finally {
          setPending(false);
        }
      }}
      onBlur={disarm}
      className={`${className} ${armed ? "border-rose-600 bg-rose-600 text-white hover:bg-rose-700" : ""}`}
    >
      {pending ? pendingLabel : armed ? confirmLabel : label}
    </button>
  );
}

/* ─── Empty / loading / error states ──────────────────────────────────────── */

export function Panel({
  children,
  className = "",
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      className={`rounded-lg border border-neutral-200 bg-white ${className}`}
    >
      {children}
    </div>
  );
}

export function EmptyState({
  title,
  description,
  action,
}: {
  title: string;
  description?: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="rounded-lg border border-dashed border-neutral-300 px-6 py-10 text-center">
      <p className="text-sm font-medium text-neutral-800">{title}</p>
      {description && (
        <p className="mx-auto mt-1 max-w-md text-sm text-neutral-500">
          {description}
        </p>
      )}
      {action && <div className="mt-4 flex justify-center">{action}</div>}
    </div>
  );
}

export function InlineAlert({
  tone = "error",
  children,
}: {
  tone?: "error" | "warning" | "success";
  children: React.ReactNode;
}) {
  const tones = {
    error: "border-rose-200 bg-rose-50 text-rose-800",
    warning: "border-amber-200 bg-amber-50 text-amber-900",
    success: "border-emerald-200 bg-emerald-50 text-emerald-800",
  };

  return (
    <div
      role={tone === "success" ? "status" : "alert"}
      className={`rounded-md border px-3 py-2 text-sm ${tones[tone]}`}
    >
      {children}
    </div>
  );
}
