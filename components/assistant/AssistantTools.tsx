"use client";

import { useAgent, useFrontendTool } from "@copilotkit/react-core/v2";
import { useQueryClient } from "@tanstack/react-query";
import { z } from "zod";
import { useMailStore } from "@/store/mail-store";
import { buildGmailQuery, describeFilters } from "@/lib/gmail/query";
import { forwardSubject, replyFields } from "@/lib/gmail/mime";
import { forwardQuote } from "@/lib/format";
import { fetchEmailDetail, fetchEmailList } from "@/hooks/use-mailbox";
import { fetchJson } from "@/lib/fetch-json";
import type { EmailListResponse, Filters, MailFolder } from "@/lib/types";
import { typeIntoCompose } from "./typewriter";
import { lastUserPrompt } from "@/lib/agent-text";
import { recordComposeAsAiDraft } from "@/hooks/use-ai-drafts";
import { replySuggestionsQuery, summaryQuery } from "@/hooks/use-email-ai";
import type { AiDraftKind } from "@/lib/drafts/schema";

/**
 * Every lever the assistant can pull. Handlers run IN THE BROWSER and only
 * call the same store actions / API routes the human UI uses — the AI can't
 * do anything a user couldn't do by clicking. Handlers stay single-turn
 * (mutate state, return a short string for the model to narrate).
 */
export function AssistantTools() {
  const queryClient = useQueryClient();
  const { agent } = useAgent();

  /**
   * Saves the draft now in the compose card to the Firestore AI history,
   * with the user's request as its prompt, and links the card to that record
   * (further edits autosave there, see ComposeModal). History is a side
   * record: if it fails, the draft itself is untouched.
   */
  const recordAiDraft = async (kind: AiDraftKind): Promise<string> => {
    if (!useMailStore.getState().compose.open) return "";
    const saved = await recordComposeAsAiDraft(
      queryClient,
      kind,
      lastUserPrompt(agent.messages)
    );
    return saved
      ? " Saved to the AI draft history."
      : " (Draft history could not be saved.)";
  };

  /** Fetches through the React Query cache, so the UI and the AI share data. */
  const fetchListCached = (filters: Filters): Promise<EmailListResponse> => {
    const q = buildGmailQuery(filters);
    return queryClient.fetchQuery({
      queryKey: ["messages", filters.folder, q],
      queryFn: () => fetchEmailList(filters.folder, q),
      staleTime: 10_000,
    });
  };

  const detailCached = (id: string) =>
    queryClient.fetchQuery({
      queryKey: ["message", id],
      queryFn: () => fetchEmailDetail(id),
      staleTime: 5 * 60_000,
    });

  useFrontendTool({
    name: "composeEmail",
    description:
      "Open the compose window and visibly fill in the draft. Use for any new email the user asks you to write. All fields optional — fill what you know.",
    parameters: z.object({
      to: z.string().optional().describe("Recipient email address"),
      cc: z.string().optional(),
      subject: z.string().optional(),
      body: z.string().optional().describe("Plain-text body"),
    }),
    handler: async (draft) => {
      await typeIntoCompose(draft, { fresh: true });
      const saved = await recordAiDraft("compose");
      return `Compose window is open and filled. The user reviews it and clicks Send themselves.${saved}`;
    },
  });

  useFrontendTool({
    name: "updateComposeDraft",
    description:
      "Change fields of the compose draft that is already open (e.g. rewrite the body, change the subject). Only pass the fields to change.",
    parameters: z.object({
      to: z.string().optional(),
      cc: z.string().optional(),
      subject: z.string().optional(),
      body: z.string().optional(),
    }),
    handler: async (partial) => {
      if (!useMailStore.getState().compose.open) {
        return "No compose window is open — use composeEmail instead.";
      }
      await typeIntoCompose(partial, { fresh: false });
      // A linked draft autosaves its changes; an unlinked one (written by
      // hand, now edited by the AI) becomes a new history entry.
      if (useMailStore.getState().compose.aiDraftId) return "Draft updated.";
      return `Draft updated.${await recordAiDraft("compose")}`;
    },
  });

  useFrontendTool({
    name: "applyFilters",
    description:
      "Filter/search the email list in the MAIN UI. MERGES with current filters — call clearFilters first for a fresh search. Returns how many emails match.",
    parameters: z.object({
      unreadOnly: z.boolean().optional().describe("Only unread emails"),
      from: z.string().optional().describe("Sender name or email"),
      subject: z.string().optional().describe("Words that must appear in the subject"),
      text: z.string().optional().describe("Free-text search over the whole email"),
      after: z.string().optional().describe("YYYY-MM-DD — emails on/after this date"),
      before: z.string().optional().describe("YYYY-MM-DD — emails before this date"),
      folder: z.enum(["inbox", "sent"]).optional(),
      raw: z
        .string()
        .optional()
        .describe(
          'Escape hatch: raw Gmail search operators, e.g. "has:attachment"'
        ),
    }),
    handler: async (partial) => {
      const store = useMailStore.getState();
      store.setFilters(partial as Partial<Filters>);
      const filters = useMailStore.getState().filters;
      const result = await fetchListCached(filters);
      const n = result.emails.length;
      return `Main list now shows ${n}${n === 25 ? "+" : ""} emails (${describeFilters(filters)}). Top results: ${result.emails
        .slice(0, 5)
        .map((e) => `"${e.subject}" from ${e.from.name || e.from.email} [id ${e.id}]`)
        .join("; ")}`;
    },
  });

  useFrontendTool({
    name: "clearFilters",
    description: "Reset all filters/search on the email list (keeps the current folder).",
    handler: async () => {
      useMailStore.getState().clearFilters();
      return "Filters cleared — the full list is showing.";
    },
  });

  useFrontendTool({
    name: "openEmail",
    description:
      "Open one email in the reading pane. Get the emailId from the visible-emails context or from an applyFilters result.",
    parameters: z.object({
      emailId: z.string().describe("The Gmail message id"),
    }),
    handler: async ({ emailId }) => {
      useMailStore.getState().openEmail(emailId);
      try {
        const detail = await detailCached(emailId);
        return `Opened "${detail.subject}" from ${detail.from.name || detail.from.email}.`;
      } catch {
        return "Opened the email.";
      }
    },
  });

  /**
   * Opens the email (so the user sees the AI card appear on it) and returns
   * its details, or a message for the model if nothing can be opened.
   */
  const openForAi = async (emailId?: string) => {
    const id = emailId ?? useMailStore.getState().openEmailId;
    if (!id) return null;
    if (useMailStore.getState().openEmailId !== id) {
      useMailStore.getState().openEmail(id);
    }
    return detailCached(id);
  };

  const aiFailure = (error: unknown) =>
    error instanceof Error ? error.message : "The AI request failed.";

  useFrontendTool({
    name: "summarizeEmail",
    description:
      'Summarise an email conversation (the open one if emailId is omitted): "summarise this", "what is this email about", "TL;DR". Reads the WHOLE thread, not just the preview in your context. The summary card also appears on screen.',
    parameters: z.object({
      emailId: z.string().optional().describe("The Gmail message id"),
    }),
    handler: async ({ emailId }) => {
      try {
        const email = await openForAi(emailId);
        if (!email) return "No email is open — open one first or provide an emailId.";
        // Same cache as the ✦ Summarise button, so the card shows it too.
        const s = await queryClient.fetchQuery(summaryQuery(email.threadId));
        return JSON.stringify({
          shownOnScreen: true,
          subject: email.subject,
          summary: s.summary,
          keyPoints: s.keyPoints,
          actionItemsForUser: s.actionItems,
        });
      } catch (error) {
        return `Couldn't summarise: ${aiFailure(error)}`;
      }
    },
  });

  useFrontendTool({
    name: "suggestReplies",
    description:
      'Get 3 different reply options for an email conversation (the open one if emailId is omitted): "how should I reply", "give me reply options". The options appear on screen for the user to click. To use one, call replyToEmail with that option\'s body (adapt it if the user asks).',
    parameters: z.object({
      emailId: z.string().optional().describe("The Gmail message id"),
    }),
    handler: async ({ emailId }) => {
      try {
        const email = await openForAi(emailId);
        if (!email) return "No email is open — open one first or provide an emailId.";
        // Same cache as the ✦ Suggest replies button, so the cards show them.
        const options = await queryClient.fetchQuery(
          replySuggestionsQuery(email.threadId)
        );
        return JSON.stringify({
          shownOnScreen: true,
          emailId: email.id,
          options: options.map((o, i) => ({ number: i + 1, label: o.label, body: o.body })),
        });
      } catch (error) {
        return `Couldn't suggest replies: ${aiFailure(error)}`;
      }
    },
  });

  useFrontendTool({
    name: "replyToEmail",
    description:
      'Open a pre-filled reply. If emailId is omitted, replies to the currently open email ("reply to this"). Fills the body you provide with a visible typing effect.',
    parameters: z.object({
      emailId: z.string().optional(),
      body: z.string().optional().describe("The reply text"),
    }),
    handler: async ({ emailId, body }) => {
      const id = emailId ?? useMailStore.getState().openEmailId;
      if (!id) return "No email is open — open one first or provide an emailId.";
      const original = await detailCached(id);
      const { draft, context } = replyFields(original);
      await typeIntoCompose(
        { ...draft, body: body ?? "" },
        { fresh: true, replyTo: context }
      );
      const saved = await recordAiDraft("reply");
      return `Reply to "${original.subject}" is drafted. The user reviews and clicks Send.${saved}`;
    },
  });

  useFrontendTool({
    name: "forwardEmail",
    description:
      "Forward an email (the open one if emailId is omitted) to a new recipient, with an optional note above the quoted original.",
    parameters: z.object({
      emailId: z.string().optional(),
      to: z.string().describe("Recipient email address"),
      note: z.string().optional().describe("Text to place above the forwarded content"),
    }),
    handler: async ({ emailId, to, note }) => {
      const id = emailId ?? useMailStore.getState().openEmailId;
      if (!id) return "No email is open — open one first or provide an emailId.";
      const original = await detailCached(id);
      await typeIntoCompose(
        {
          to,
          subject: forwardSubject(original.subject),
          body: (note ?? "") + forwardQuote(original),
        },
        { fresh: true }
      );
      const saved = await recordAiDraft("forward");
      return `Forward of "${original.subject}" is drafted to ${to}.${saved}`;
    },
  });

  useFrontendTool({
    name: "showDraftHistory",
    description:
      "Show the user's history of AI-generated drafts (saved in the app), optionally searched. Use when they ask for previous/old/saved AI drafts.",
    parameters: z.object({
      query: z
        .string()
        .optional()
        .describe("Words to search for in recipient, subject, body or original request"),
    }),
    handler: async ({ query }) => {
      useMailStore.getState().showAiDrafts(query ?? "");
      return query
        ? `Draft history is open, searching for "${query}".`
        : "Draft history is open.";
    },
  });

  useFrontendTool({
    name: "navigate",
    description: "Switch the main view between the Inbox and Sent folders.",
    parameters: z.object({
      folder: z.enum(["inbox", "sent"]),
    }),
    handler: async ({ folder }) => {
      useMailStore.getState().navigate(folder as MailFolder);
      return `Now showing ${folder}.`;
    },
  });

  useFrontendTool({
    name: "markRead",
    description: "Mark one or more emails as read or unread.",
    parameters: z.object({
      emailIds: z.array(z.string()).max(25),
      read: z.boolean(),
    }),
    handler: async ({ emailIds, read }) => {
      await Promise.all(
        emailIds.map((id) =>
          fetchJson(`/api/mail/messages/${id}`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ read }),
          })
        )
      );
      queryClient.invalidateQueries({ queryKey: ["messages"] });
      return `Marked ${emailIds.length} email(s) as ${read ? "read" : "unread"}.`;
    },
  });

  return null;
}
