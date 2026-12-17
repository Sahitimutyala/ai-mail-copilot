"use client";

import type { UseQueryResult } from "@tanstack/react-query";
import type { ThreadSummary } from "@/lib/ai/summarize";
import { AiCard, AiError, AiLoading } from "./AiCard";

/** Result card for "✦ Summarise" (the button lives in EmailAiPanel). */
export function SummaryCard({ query }: { query: UseQueryResult<ThreadSummary> }) {
  const { data, isFetching, isError, error, refetch } = query;

  return (
    <AiCard title="AI summary">
      {isFetching && !data ? (
        <AiLoading label="Reading the conversation…" />
      ) : isError ? (
        <AiError error={error} onRetry={() => refetch()} />
      ) : data ? (
        <div className="space-y-3 text-zinc-800 dark:text-zinc-200">
          <p className="leading-relaxed">{data.summary}</p>

          {data.keyPoints.length > 0 && (
            <div>
              <p className="mb-1 text-xs font-medium text-zinc-500">Key points</p>
              <ul className="list-disc space-y-0.5 pl-5">
                {data.keyPoints.map((point, i) => (
                  <li key={i}>{point}</li>
                ))}
              </ul>
            </div>
          )}

          {data.actionItems.length > 0 && (
            <div>
              <p className="mb-1 text-xs font-medium text-zinc-500">For you to do</p>
              <ul className="space-y-0.5">
                {data.actionItems.map((item, i) => (
                  <li key={i} className="flex gap-2">
                    <span aria-hidden className="text-indigo-500">☐</span>
                    {item}
                  </li>
                ))}
              </ul>
            </div>
          )}

          <p className="text-xs text-zinc-400">
            AI-generated. Check important details in the email itself.
          </p>
        </div>
      ) : null}
    </AiCard>
  );
}
