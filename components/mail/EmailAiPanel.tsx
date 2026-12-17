"use client";

import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useReplySuggestions, useThreadSummary } from "@/hooks/use-email-ai";
import { recordComposeAsAiDraft } from "@/hooks/use-ai-drafts";
import { replyFields } from "@/lib/gmail/mime";
import { useMailStore } from "@/store/mail-store";
import type { ReplySuggestion } from "@/lib/ai/replies";
import type { EmailDetail } from "@/lib/types";
import { SummaryCard } from "./EmailSummary";
import { ReplySuggestionsCard } from "./ReplySuggestions";

/**
 * AI tools above an open email: "✦ Summarise" and "✦ Suggest replies".
 * Nothing is sent to the AI until the user clicks. Render with
 * key={threadId} so each conversation starts with just the buttons
 * (cached results from earlier still show straight away).
 */
export function EmailAiPanel({ email }: { email: EmailDetail }) {
  const queryClient = useQueryClient();
  const openCompose = useMailStore((s) => s.openCompose);
  const [wantSummary, setWantSummary] = useState(false);
  const [wantReplies, setWantReplies] = useState(false);

  const summary = useThreadSummary(email.threadId, wantSummary);
  const replies = useReplySuggestions(email.threadId, wantReplies);

  // Also show a card when the chat assistant asked (it shares this cache).
  const showSummary = wantSummary || summary.data !== undefined || summary.isFetching;
  const showReplies = wantReplies || replies.data !== undefined || replies.isFetching;

  const pickSuggestion = (s: ReplySuggestion) => {
    const { draft, context } = replyFields(email);
    openCompose({ ...draft, body: s.body }, context);
    // Keep it in the AI draft history (Firestore). Edits made in the
    // compose window autosave to the same record.
    void recordComposeAsAiDraft(queryClient, "reply", `Smart reply: ${s.label}`);
  };

  const buttonClass =
    "flex items-center gap-1.5 rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-sm font-medium text-indigo-700 transition hover:bg-indigo-100 dark:border-indigo-900 dark:bg-indigo-950/50 dark:text-indigo-300 dark:hover:bg-indigo-950";

  return (
    <>
      {(!showSummary || !showReplies) && (
        <div className="mb-4 flex flex-wrap gap-2">
          {!showSummary && (
            <button onClick={() => setWantSummary(true)} className={buttonClass}>
              ✦ Summarise
            </button>
          )}
          {!showReplies && (
            <button onClick={() => setWantReplies(true)} className={buttonClass}>
              ✦ Suggest replies
            </button>
          )}
        </div>
      )}
      {showSummary && <SummaryCard query={summary} />}
      {showReplies && <ReplySuggestionsCard query={replies} onUse={pickSuggestion} />}
    </>
  );
}
