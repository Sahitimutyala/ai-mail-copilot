import { describe, expect, it, vi } from "vitest";
import {
  createDraft,
  deleteDraft,
  getDraft,
  listDrafts,
  updateDraft,
  type DraftDeps,
} from "@/lib/drafts/handlers";
import { memoryDraftRepository, type DraftRepository } from "@/lib/drafts/repository";
import type { AiDraft } from "@/lib/drafts/schema";

/**
 * End-to-end workflow of the /api/drafts handlers (the same functions the
 * Next.js routes call), with an in-memory store standing in for Firestore.
 */

const ALICE = { id: "google-alice", email: "alice@example.com" };
const BOB = { id: "google-bob", email: "bob@example.com" };

function setup() {
  let clock = Date.parse("2026-12-01T10:00:00Z");
  const repo = memoryDraftRepository(() => new Date((clock += 60_000)));
  let user: typeof ALICE | null = ALICE;
  const deps: DraftDeps = { getUser: async () => user, getRepo: () => repo };
  return {
    deps,
    signInAs: (u: typeof ALICE | null) => (user = u),
  };
}

const post = (body: unknown) =>
  new Request("http://test/api/drafts", {
    method: "POST",
    body: JSON.stringify(body),
  });
const patch = (body: unknown) =>
  new Request("http://test/api/drafts/x", {
    method: "PATCH",
    body: JSON.stringify(body),
  });
const list = (q = "") =>
  new Request(`http://test/api/drafts${q ? `?q=${encodeURIComponent(q)}` : ""}`);

async function body<T>(res: Response): Promise<T> {
  return (await res.json()) as T;
}

describe("AI draft history API", () => {
  it("runs the full workflow: save, list, search, view, edit, delete", async () => {
    const { deps } = setup();

    // 1. The assistant saves two drafts.
    const r1 = await createDraft(
      post({
        to: "sarah@example.com",
        subject: "Team offsite",
        body: "Hi Sarah, shall we book the venue?",
        prompt: "write to sarah about the offsite venue",
        kind: "compose",
      }),
      deps
    );
    expect(r1.status).toBe(201);
    const first = await body<AiDraft>(r1);
    expect(first).toMatchObject({
      to: "sarah@example.com",
      subject: "Team offsite",
      prompt: "write to sarah about the offsite venue",
      kind: "compose",
      replyTo: null,
      gmailDraftId: null,
    });
    expect(first.id).toBeTruthy();
    expect(first.createdAt).toBe(first.updatedAt);

    const second = await body<AiDraft>(
      await createDraft(
        post({
          to: "ops@example.com",
          subject: "Re: Invoice 1042",
          body: "Thanks, paid today.",
          prompt: "reply that the invoice is paid",
          kind: "reply",
          replyTo: { threadId: "t1", inReplyTo: "<m1@x>", references: "<m1@x>" },
        }),
        deps
      )
    );

    // 2. History lists newest first.
    const all = await body<{ drafts: AiDraft[] }>(await listDrafts(list(), deps));
    expect(all.drafts.map((d) => d.id)).toEqual([second.id, first.id]);

    // 3. Search matches subject, body, recipient and the original prompt.
    const byPrompt = await body<{ drafts: AiDraft[] }>(
      await listDrafts(list("VENUE sarah"), deps)
    );
    expect(byPrompt.drafts.map((d) => d.id)).toEqual([first.id]);
    const byRecipient = await body<{ drafts: AiDraft[] }>(
      await listDrafts(list("ops@"), deps)
    );
    expect(byRecipient.drafts.map((d) => d.id)).toEqual([second.id]);

    // 4. View one; reply threading survives for "continue editing".
    const viewed = await body<AiDraft>(await getDraft(second.id, deps));
    expect(viewed.replyTo).toEqual({ threadId: "t1", inReplyTo: "<m1@x>", references: "<m1@x>" });

    // 5. Continue editing: content changes, prompt and creation date stay.
    const edited = await updateDraft(
      patch({ body: "Hi Sarah, I booked the venue.", gmailDraftId: "r-123" }),
      first.id,
      deps
    );
    expect(edited.status).toBe(200);
    const editedDraft = await body<AiDraft>(edited);
    expect(editedDraft).toMatchObject({
      body: "Hi Sarah, I booked the venue.",
      gmailDraftId: "r-123",
      prompt: first.prompt,
      createdAt: first.createdAt,
    });
    expect(editedDraft.updatedAt > first.updatedAt).toBe(true);

    // 6. Delete.
    expect((await deleteDraft(first.id, deps)).status).toBe(200);
    expect((await getDraft(first.id, deps)).status).toBe(404);
    const after = await body<{ drafts: AiDraft[] }>(await listDrafts(list(), deps));
    expect(after.drafts.map((d) => d.id)).toEqual([second.id]);
  });

  it("keeps each user's drafts private", async () => {
    const { deps, signInAs } = setup();
    const alices = await body<AiDraft>(
      await createDraft(post({ subject: "Alice's secret", body: "x" }), deps)
    );

    signInAs(BOB);
    const bobsView = await body<{ drafts: AiDraft[] }>(await listDrafts(list(), deps));
    expect(bobsView.drafts).toEqual([]);
    expect((await getDraft(alices.id, deps)).status).toBe(404);
    expect((await updateDraft(patch({ body: "hacked" }), alices.id, deps)).status).toBe(404);
    expect((await deleteDraft(alices.id, deps)).status).toBe(404);

    signInAs(ALICE);
    const intact = await body<AiDraft>(await getDraft(alices.id, deps));
    expect(intact.body).toBe("x");
  });

  it("ignores any owner fields a client tries to send", async () => {
    const { deps } = setup();
    const res = await createDraft(post({ subject: "s", ownerId: BOB.id }), deps);
    expect(res.status).toBe(400);
  });

  it("requires a signed-in user", async () => {
    const { deps, signInAs } = setup();
    signInAs(null);
    expect((await listDrafts(list(), deps)).status).toBe(401);
    expect((await createDraft(post({ subject: "s" }), deps)).status).toBe(401);
    expect((await getDraft("abc", deps)).status).toBe(401);
    expect((await deleteDraft("abc", deps)).status).toBe(401);
  });

  it("explains when Firestore isn't configured", async () => {
    const deps: DraftDeps = { getUser: async () => ALICE, getRepo: () => null };
    const res = await listDrafts(list(), deps);
    expect(res.status).toBe(503);
    expect(await body(res)).toMatchObject({ code: "not_configured" });
  });

  it("rejects invalid input", async () => {
    const { deps } = setup();
    expect((await createDraft(post({ kind: "spam" }), deps)).status).toBe(400);
    expect((await createDraft(post({ body: "x".repeat(100_001) }), deps)).status).toBe(400);
    const bad = new Request("http://test/api/drafts", { method: "POST", body: "{nope" });
    expect((await createDraft(bad, deps)).status).toBe(400);
    const d = await body<AiDraft>(await createDraft(post({ subject: "s" }), deps));
    expect((await updateDraft(patch({}), d.id, deps)).status).toBe(400);
    expect((await updateDraft(patch({ prompt: "rewrite" }), d.id, deps)).status).toBe(400);
  });

  it("rejects ids that could escape the user's collection", async () => {
    const { deps } = setup();
    for (const id of ["../google-bob/aiDrafts/x", "a/b", "", "x".repeat(65)]) {
      expect((await getDraft(id, deps)).status).toBe(404);
      expect((await deleteDraft(id, deps)).status).toBe(404);
    }
  });

  it("hides storage errors from the client", async () => {
    const failing = {
      list: async () => {
        throw new Error("PERMISSION_DENIED: internal project detail");
      },
    } as unknown as DraftRepository;
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const res = await listDrafts(list(), { getUser: async () => ALICE, getRepo: () => failing });
    expect(res.status).toBe(500);
    expect(JSON.stringify(await body(res))).not.toContain("PERMISSION_DENIED");
    spy.mockRestore();
  });
});
