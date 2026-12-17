import type { ThreadMessage } from "@/lib/types";
import { decodeEntities } from "./parse";

/**
 * Pure helpers that turn raw email bodies into the short, de-duplicated text
 * the AI reads. No I/O, so they are fully unit-testable.
 */

/** Each message is capped so one huge email can't crowd out the rest. */
export const MAX_MESSAGE_CHARS = 4000;
/** Whole-thread budget sent to the model (~3k tokens). */
export const MAX_THREAD_CHARS = 12000;

/** Rough plain-text version of an HTML-only email. */
export function htmlToText(html: string): string {
  const stripped = html
    .replace(/<(style|script|head)[\s\S]*?<\/\1>/gi, "")
    // Quoted history lives in <blockquote> in most HTML replies.
    .replace(/<blockquote[\s\S]*?<\/blockquote>/gi, "")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|li|tr|h[1-6])>/gi, "\n")
    .replace(/<[^>]+>/g, "");
  return tidy(decodeEntities(stripped));
}

/**
 * Markers where the quoted history or signature begins. Everything from the
 * earliest match onwards is dropped.
 */
const CUT_MARKERS: RegExp[] = [
  // Gmail/Apple: "On Mon, 1 Jan 2026 at 10:00, Sam <s@x.com> wrote:"
  // (Gmail often wraps this line in two.)
  /^On\b[^\n]*(?:\n[^\n]*)?\bwrote:[ \t]*$/m,
  // Outlook
  /^-{2,}\s*Original Message\s*-{2,}/im,
  /^From:[^\n]*\n(?:Sent|Date):/m,
  /^_{10,}[ \t]*$/m,
  // Standard signature delimiter "-- "
  /^--[ \t]*$/m,
];

/** Remove quoted replies, signatures and mobile footers from one message. */
export function stripQuoted(text: string): string {
  const normalized = text.replace(/\r\n?/g, "\n");

  let cut = normalized.length;
  for (const marker of CUT_MARKERS) {
    const match = marker.exec(normalized);
    if (match && match.index < cut) cut = match.index;
  }

  const kept = normalized
    .slice(0, cut)
    .split("\n")
    .filter((line) => !line.startsWith(">"))
    .filter((line) => !/^Sent from my \w+/i.test(line.trim()))
    .join("\n");

  const result = tidy(shortenLinks(kept));
  // An inline reply can be *all* quote; better to keep it than send nothing.
  return result || tidy(normalized);
}

/**
 * Tracking links can be hundreds of characters of noise the AI can't use.
 * Replace long URLs (and their <...> wrappers) with just the domain.
 */
export function shortenLinks(text: string): string {
  return text.replace(/<?(https?:\/\/[^\s<>]+)>?/g, (whole, url: string) => {
    if (url.length <= 60) return whole;
    try {
      return `[link: ${new URL(url).hostname}]`;
    } catch {
      return "[link]";
    }
  });
}

/**
 * Keep the newest messages that fit the budget, returned oldest-first.
 * The newest message is always kept (truncated if needed).
 */
export function limitThread(
  messages: ThreadMessage[],
  maxTotal = MAX_THREAD_CHARS,
  maxEach = MAX_MESSAGE_CHARS
): { messages: ThreadMessage[]; omitted: number } {
  const kept: ThreadMessage[] = [];
  let total = 0;

  for (let i = messages.length - 1; i >= 0; i--) {
    const msg = messages[i];
    const text = truncate(msg.text, maxEach);
    if (kept.length > 0 && total + text.length > maxTotal) break;
    kept.unshift({ ...msg, text });
    total += text.length;
  }

  return { messages: kept, omitted: messages.length - kept.length };
}

function truncate(text: string, max: number): string {
  return text.length <= max ? text : `${text.slice(0, max).trimEnd()}…`;
}

function tidy(text: string): string {
  return text
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}
