import { describe, expect, it } from "vitest";
import {
  createDraftSchema,
  filterDrafts,
  isValidDraftId,
  type AiDraft,
} from "@/lib/drafts/schema";
import { lastUserPrompt } from "@/lib/agent-text";

const draft = (over: Partial<AiDraft>): AiDraft => ({
  id: "d",
  to: "",
  cc: "",
  subject: "",
  body: "",
  prompt: "",
  kind: "compose",
  replyTo: null,
  gmailDraftId: null,
  createdAt: "2026-12-01T00:00:00.000Z",
  updatedAt: "2026-12-01T00:00:00.000Z",
  ...over,
});

describe("draft schema", () => {
  it("fills defaults for a minimal draft", () => {
    expect(createDraftSchema.parse({})).toEqual({
      to: "",
      cc: "",
      subject: "",
      body: "",
      prompt: "",
      kind: "compose",
      replyTo: null,
      gmailDraftId: null,
    });
  });

  it("accepts only url-safe ids", () => {
    expect(isValidDraftId("AbC_12-x")).toBe(true);
    expect(isValidDraftId("a/b")).toBe(false);
    expect(isValidDraftId("..")).toBe(false);
  });
});

describe("filterDrafts", () => {
  const drafts = [
    draft({ id: "1", subject: "Quarterly report", to: "boss@corp.com" }),
    draft({ id: "2", body: "Lunch on Friday?", prompt: "invite Tom to lunch" }),
  ];

  it("returns everything for an empty query", () => {
    expect(filterDrafts(drafts, "  ")).toHaveLength(2);
  });

  it("is case-insensitive and needs every word", () => {
    expect(filterDrafts(drafts, "QUARTERLY boss").map((d) => d.id)).toEqual(["1"]);
    expect(filterDrafts(drafts, "tom lunch").map((d) => d.id)).toEqual(["2"]);
    expect(filterDrafts(drafts, "tom report")).toEqual([]);
  });
});

describe("lastUserPrompt", () => {
  it("returns the latest user message text", () => {
    expect(
      lastUserPrompt([
        { role: "user", content: "first ask" },
        { role: "assistant", content: "ok" },
        { role: "user", content: [{ type: "text", text: "write to Sam" }] },
        { role: "tool", content: "done" },
      ])
    ).toBe("write to Sam");
  });

  it("is empty when there is no user message", () => {
    expect(lastUserPrompt([{ role: "assistant", content: "hi" }])).toBe("");
  });
});
