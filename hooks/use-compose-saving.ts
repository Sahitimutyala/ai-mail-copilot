"use client";

import { useEffect, useRef, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useMailStore } from "@/store/mail-store";
import { draftToPayload } from "@/hooks/use-send";
import { AI_DRAFTS_KEY, patchAiDraft, saveGmailDraft } from "@/hooks/use-ai-drafts";

export type AutosaveStatus = "off" | "saved" | "saving" | "error";

const AUTOSAVE_DELAY_MS = 1000;

/**
 * Keeps the AI-history record linked to the compose card in sync with it:
 * edits (by the user, or by the AI via updateComposeDraft) are saved to
 * Firestore a second after typing stops. Does nothing for drafts that
 * aren't linked to a history record.
 */
export function useHistoryAutosave(): AutosaveStatus {
  const open = useMailStore((s) => s.compose.open);
  const aiDraftId = useMailStore((s) => s.compose.aiDraftId);
  const animating = useMailStore((s) => s.compose.animating);
  const draft = useMailStore((s) => s.compose.draft);
  const queryClient = useQueryClient();
  const [status, setStatus] = useState<Exclude<AutosaveStatus, "off">>("saved");
  // The content last known to be stored for the linked record.
  const stored = useRef<{ id?: string; snapshot: string }>({ snapshot: "" });

  useEffect(() => {
    if (!open || !aiDraftId || animating) return;
    const snapshot = JSON.stringify(draft);
    if (stored.current.id !== aiDraftId) {
      // Just linked (fresh AI draft, or reopened from history): already stored.
      stored.current = { id: aiDraftId, snapshot };
      return;
    }
    if (stored.current.snapshot === snapshot) return;

    const timer = setTimeout(async () => {
      setStatus("saving");
      try {
        await patchAiDraft(aiDraftId, draft);
        stored.current = { id: aiDraftId, snapshot };
        setStatus("saved");
        queryClient.invalidateQueries({ queryKey: AI_DRAFTS_KEY });
      } catch (error) {
        console.warn("AI draft history: autosave failed", error);
        setStatus("error");
      }
    }, AUTOSAVE_DELAY_MS);
    return () => clearTimeout(timer);
  }, [open, aiDraftId, animating, draft, queryClient]);

  return aiDraftId ? status : "off";
}

/**
 * "Save to Gmail Drafts": stores the compose card as a real Gmail draft via
 * the Gmail API (updating the same one on repeat saves) and records its id
 * on the linked AI-history entry.
 */
export function useSaveToGmail() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async () => {
      const { compose } = useMailStore.getState();
      const { gmailDraftId } = await saveGmailDraft({
        ...draftToPayload(),
        gmailDraftId: compose.gmailDraftId,
      });
      const now = useMailStore.getState();
      if (now.compose.open) now.setComposeLinks({ gmailDraftId });
      if (compose.aiDraftId) {
        // Best effort: the Gmail draft is saved even if history isn't reachable.
        await patchAiDraft(compose.aiDraftId, { gmailDraftId }).catch((error) =>
          console.warn("AI draft history: could not link Gmail draft", error)
        );
        queryClient.invalidateQueries({ queryKey: AI_DRAFTS_KEY });
      }
      return gmailDraftId;
    },
  });
}
