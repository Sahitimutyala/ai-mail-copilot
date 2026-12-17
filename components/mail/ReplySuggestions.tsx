"use client";

import type { UseQueryResult } from "@tanstack/react-query";
import type { ReplySuggestion } from "@/lib/ai/replies";
import { AiCard, AiError, AiLoading, SmallButton } from "./AiCard";

/**
 * Result card for "✦ Suggest replies". Choosing a suggestion only opens it
 * in the reply window: the user reviews and edits it there, then decides
 * whether to save it to Gmail Drafts or send it.
 */
export function ReplySuggestionsCard({
  query,
  onUse,
}: {
  query: UseQueryResult<ReplySuggestion[]>;
  onUse: (suggestion: ReplySuggestion) => void;
}) {
  const { data, isFetching, isError, error, refetch } = query;

  return (
    <AiCard
      title="Suggested replies"
      action={
        data && (
          <SmallButton onClick={() => refetch()} disabled={isFetching}>
            {isFetching ? "Thinking…" : "↻ Other ideas"}
          </SmallButton>
        )
      }
    >
      {isFetching && !data ? (
        <AiLoading label="Writing reply ideas…" />
      ) : isError && !data ? (
        <AiError error={error} onRetry={() => refetch()} />
      ) : data ? (
        <>
          <ul className={`space-y-2 ${isFetching ? "opacity-50" : ""}`}>
            {data.map((s, i) => (
              <li key={i}>
                <button
                  onClick={() => onUse(s)}
                  disabled={isFetching}
                  className="w-full rounded-lg border border-zinc-200 bg-white p-3 text-left transition hover:border-indigo-400 hover:shadow-sm dark:border-zinc-700 dark:bg-zinc-900 dark:hover:border-indigo-500"
                >
                  <span className="block font-medium text-zinc-900 dark:text-zinc-100">
                    {s.label}
                  </span>
                  <span className="mt-0.5 line-clamp-2 whitespace-pre-line text-xs text-zinc-500">
                    {s.body}
                  </span>
                </button>
              </li>
            ))}
          </ul>
          {isError && (
            <p className="mt-2 text-xs text-red-600 dark:text-red-400">
              {error instanceof Error ? error.message : "Couldn't get new ideas."}
            </p>
          )}
          <p className="mt-2 text-xs text-zinc-400">
            Pick one to open it in the reply window. You can edit it there, and fill
            in anything in [brackets], before saving or sending.
          </p>
        </>
      ) : null}
    </AiCard>
  );
}
