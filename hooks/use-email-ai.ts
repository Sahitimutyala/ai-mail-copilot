"use client";

import { useQuery } from "@tanstack/react-query";
import { fetchJson } from "@/lib/fetch-json";
import type { ThreadSummary } from "@/lib/ai/summarize";
import type { ReplySuggestion } from "@/lib/ai/replies";

/**
 * Data for the AI features in the reading pane. The buttons (EmailAiPanel)
 * and the chat assistant (AssistantTools) share these query options, so they
 * share one cache: asking the assistant fills the card on screen, and an
 * answer is never paid for twice. Nothing is fetched until asked; answers
 * are kept for the session. retry: false because each attempt is a model
 * call; the user can retry.
 */

const postThread = <T,>(url: string, threadId: string) =>
  fetchJson<T>(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ threadId }),
  });

const shared = { staleTime: Infinity, gcTime: 30 * 60_000, retry: false } as const;

export const summaryQuery = (threadId: string) => ({
  ...shared,
  queryKey: ["summary", threadId],
  queryFn: () => postThread<ThreadSummary>("/api/ai/summarize", threadId),
});

export const replySuggestionsQuery = (threadId: string) => ({
  ...shared,
  queryKey: ["replySuggestions", threadId],
  queryFn: async () =>
    (
      await postThread<{ suggestions: ReplySuggestion[] }>(
        "/api/ai/reply-suggestions",
        threadId
      )
    ).suggestions,
});

export function useThreadSummary(threadId: string, enabled: boolean) {
  return useQuery({ ...summaryQuery(threadId), enabled });
}

export function useReplySuggestions(threadId: string, enabled: boolean) {
  return useQuery({ ...replySuggestionsQuery(threadId), enabled });
}
