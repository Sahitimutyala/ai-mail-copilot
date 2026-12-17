"use client";

import {
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
} from "@tanstack/react-query";
import { fetchJson } from "@/lib/fetch-json";
import { useMailStore } from "@/store/mail-store";
import type {
  AiDraft,
  AiDraftKind,
  AiDraftListResponse,
  AiDraftPatch,
  NewAiDraft,
} from "@/lib/drafts/schema";

/** React Query key prefix for everything in the AI draft history. */
export const AI_DRAFTS_KEY = ["aiDrafts"] as const;

const jsonInit = (method: string, body: unknown): RequestInit => ({
  method,
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
});

export function createAiDraft(input: Partial<NewAiDraft>): Promise<AiDraft> {
  return fetchJson("/api/drafts", jsonInit("POST", input));
}

export function patchAiDraft(id: string, patch: AiDraftPatch): Promise<AiDraft> {
  return fetchJson(`/api/drafts/${encodeURIComponent(id)}`, jsonInit("PATCH", patch));
}

export function removeAiDraft(id: string): Promise<{ ok: true }> {
  return fetchJson(`/api/drafts/${encodeURIComponent(id)}`, { method: "DELETE" });
}

/**
 * Saves the draft now in the compose card to the Firestore AI history and
 * links the card to that record (further edits autosave there, see
 * ComposeModal). Used by the assistant's tools and by smart replies.
 * History is a side record: if it fails, the draft itself is untouched.
 * Returns whether it was saved.
 */
export async function recordComposeAsAiDraft(
  queryClient: QueryClient,
  kind: AiDraftKind,
  prompt: string
): Promise<boolean> {
  const { compose, setComposeLinks } = useMailStore.getState();
  if (!compose.open) return false;
  try {
    const saved = await createAiDraft({
      ...compose.draft,
      kind,
      prompt,
      replyTo: compose.replyTo ?? null,
    });
    // Only link if the same compose session is still open.
    if (useMailStore.getState().compose.open) {
      setComposeLinks({ aiDraftId: saved.id });
    }
    queryClient.invalidateQueries({ queryKey: AI_DRAFTS_KEY });
    return true;
  } catch (error) {
    console.warn("AI draft history: save failed", error);
    return false;
  }
}

/** The signed-in user's draft history, filtered by the search text. */
export function useAiDraftList(query: string) {
  const q = query.trim();
  return useQuery({
    queryKey: [...AI_DRAFTS_KEY, "list", q],
    queryFn: () =>
      fetchJson<AiDraftListResponse>(
        `/api/drafts${q ? `?q=${encodeURIComponent(q)}` : ""}`
      ),
    placeholderData: (previous) => previous,
  });
}

export function useDeleteAiDraft() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: removeAiDraft,
    onSuccess: (_result, id) => {
      // A deleted record can't stay linked to an open compose card.
      const { compose, setComposeLinks } = useMailStore.getState();
      if (compose.aiDraftId === id) setComposeLinks({ aiDraftId: undefined });
      queryClient.invalidateQueries({ queryKey: AI_DRAFTS_KEY });
    },
  });
}

/** Saves the compose card as a real Gmail draft (Gmail API), updating it if already saved. */
export function saveGmailDraft(payload: {
  to: string;
  cc?: string;
  subject: string;
  body: string;
  threadId?: string;
  inReplyTo?: string;
  references?: string;
  gmailDraftId?: string;
}): Promise<{ gmailDraftId: string }> {
  return fetchJson("/api/mail/drafts", jsonInit("POST", payload));
}
