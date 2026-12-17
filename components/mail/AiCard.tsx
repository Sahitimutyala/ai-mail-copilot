"use client";

import type { ReactNode } from "react";

/** The shared frame, loading and error states for AI cards in the reading pane. */
export function AiCard({
  title,
  action,
  children,
}: {
  title: string;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section
      aria-live="polite"
      className="mb-4 rounded-xl border border-indigo-200 bg-indigo-50/60 p-4 text-sm dark:border-indigo-900 dark:bg-indigo-950/30"
    >
      <div className="mb-2 flex items-center justify-between gap-3">
        <p className="text-xs font-semibold uppercase tracking-wide text-indigo-700 dark:text-indigo-300">
          ✦ {title}
        </p>
        {action}
      </div>
      {children}
    </section>
  );
}

export function AiLoading({ label }: { label: string }) {
  return (
    <div className="animate-pulse space-y-2">
      <div className="h-3 w-full rounded bg-indigo-100 dark:bg-indigo-900/60" />
      <div className="h-3 w-4/5 rounded bg-indigo-100 dark:bg-indigo-900/60" />
      <p className="pt-1 text-xs text-indigo-500">{label}</p>
    </div>
  );
}

export function AiError({ error, onRetry }: { error: unknown; onRetry: () => void }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <p className="text-red-600 dark:text-red-400">
        {error instanceof Error ? error.message : "Something went wrong."}
      </p>
      <SmallButton onClick={onRetry}>Try again</SmallButton>
    </div>
  );
}

export function SmallButton({
  onClick,
  disabled,
  children,
}: {
  onClick: () => void;
  disabled?: boolean;
  children: ReactNode;
}) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      className="shrink-0 rounded-lg border border-zinc-300 px-2.5 py-1 text-xs text-zinc-700 hover:bg-white disabled:opacity-50 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
    >
      {children}
    </button>
  );
}
