import { z } from "zod";
import type { ReplyContext } from "@/lib/types";

/**
 * AI draft history: the shape shared by the browser and the server, plus
 * input validation and search. No server-only imports here, so it is safe
 * to use from client components and easy to unit-test.
 */

export type AiDraftKind = "compose" | "reply" | "forward";

export interface AiDraft {
  id: string;
  to: string;
  cc: string;
  subject: string;
  /** The generated (and possibly user-edited) email body */
  body: string;
  /** The user's request that produced this draft */
  prompt: string;
  kind: AiDraftKind;
  /** Threading info when the draft is a reply, so reopening keeps the thread */
  replyTo: ReplyContext | null;
  /** Id of the matching real draft in Gmail, once saved there */
  gmailDraftId: string | null;
  /** ISO 8601 */
  createdAt: string;
  /** ISO 8601 */
  updatedAt: string;
}

export interface AiDraftListResponse {
  drafts: AiDraft[];
}

// Limits keep one document far below Firestore's 1 MiB cap and stop abuse.
const short = (max: number) => z.string().max(max);
const replyToSchema = z
  .object({
    threadId: short(200),
    inReplyTo: short(2000),
    references: short(20_000),
  })
  .strict();

const fields = {
  to: short(2000),
  cc: short(2000),
  subject: short(1000),
  body: short(100_000),
  replyTo: replyToSchema.nullable(),
  gmailDraftId: short(200).nullable(),
};

export const createDraftSchema = z
  .object({
    to: fields.to.default(""),
    cc: fields.cc.default(""),
    subject: fields.subject.default(""),
    body: fields.body.default(""),
    prompt: short(5000).default(""),
    kind: z.enum(["compose", "reply", "forward"]).default("compose"),
    replyTo: fields.replyTo.default(null),
    gmailDraftId: fields.gmailDraftId.default(null),
  })
  .strict();

/** Editable after creation. The prompt and kind describe the origin and stay fixed. */
export const updateDraftSchema = z
  .object({
    to: fields.to,
    cc: fields.cc,
    subject: fields.subject,
    body: fields.body,
    replyTo: fields.replyTo,
    gmailDraftId: fields.gmailDraftId,
  })
  .partial()
  .strict()
  .refine((v) => Object.keys(v).length > 0, "Nothing to update");

export type NewAiDraft = z.infer<typeof createDraftSchema>;
export type AiDraftPatch = z.infer<typeof updateDraftSchema>;

/** Firestore document ids we mint are URL-safe; anything else is rejected. */
export function isValidDraftId(id: string): boolean {
  return /^[A-Za-z0-9_-]{1,64}$/.test(id);
}

/** First Zod issue as a short human-readable message. */
export function validationMessage(error: z.ZodError): string {
  const issue = error.issues[0];
  if (!issue) return "Invalid input";
  const path = issue.path.join(".");
  return path ? `${path}: ${issue.message}` : issue.message;
}

/**
 * Case-insensitive search: every word must appear somewhere in the
 * recipient, subject, body or original prompt.
 */
export function filterDrafts(drafts: AiDraft[], query: string): AiDraft[] {
  const terms = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (terms.length === 0) return drafts;
  return drafts.filter((d) => {
    const haystack = [d.to, d.cc, d.subject, d.body, d.prompt]
      .join("\n")
      .toLowerCase();
    return terms.every((t) => haystack.includes(t));
  });
}
