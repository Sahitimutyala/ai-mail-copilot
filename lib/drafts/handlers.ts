import {
  createDraftSchema,
  filterDrafts,
  isValidDraftId,
  updateDraftSchema,
  validationMessage,
} from "./schema";
import type { DraftRepository } from "./repository";

/**
 * Request handlers for /api/drafts. Dependencies are injected so the exact
 * same code runs in the Next.js routes and in the unit tests.
 *
 * Security model: the user id always comes from getUser() (the server-side
 * session), and every repository call is scoped to it. A draft id that
 * belongs to someone else simply isn't found: 404, never a leak.
 */

export interface DraftDeps {
  getUser: () => Promise<{ id: string; email: string } | null>;
  /** null when no storage backend is configured */
  getRepo: () => DraftRepository | null;
}

/** How many drafts the history view loads (search runs over these). */
export const HISTORY_LIMIT = 200;

const json = (body: unknown, status = 200) => Response.json(body, { status });

const NOT_CONFIGURED = {
  error:
    "Draft history isn't set up yet: add the FIREBASE_* variables to .env.local and restart.",
  code: "not_configured",
};

type Ctx =
  | { ok: false; response: Response }
  | { ok: true; userId: string; email: string; repo: DraftRepository };

async function context(deps: DraftDeps): Promise<Ctx> {
  const user = await deps.getUser();
  if (!user) {
    return {
      ok: false,
      response: json({ error: "Please sign in again." }, 401),
    };
  }
  const repo = deps.getRepo();
  if (!repo) return { ok: false, response: json(NOT_CONFIGURED, 503) };
  return { ok: true, userId: user.id, email: user.email, repo };
}

async function guard(run: () => Promise<Response>): Promise<Response> {
  try {
    return await run();
  } catch (error) {
    // Log the detail server-side; never echo storage internals to the client.
    console.error("[drafts]", error);
    return json({ error: "Draft history is unavailable right now." }, 500);
  }
}

async function readJson(req: Request): Promise<unknown> {
  try {
    return await req.json();
  } catch {
    return undefined;
  }
}

/** GET /api/drafts?q=… */
export function listDrafts(req: Request, deps: DraftDeps) {
  return guard(async () => {
    const ctx = await context(deps);
    if (!ctx.ok) return ctx.response;
    const q = new URL(req.url).searchParams.get("q") ?? "";
    const drafts = await ctx.repo.list(ctx.userId, HISTORY_LIMIT);
    return json({ drafts: filterDrafts(drafts, q) });
  });
}

/** POST /api/drafts */
export function createDraft(req: Request, deps: DraftDeps) {
  return guard(async () => {
    const ctx = await context(deps);
    if (!ctx.ok) return ctx.response;
    const parsed = createDraftSchema.safeParse(await readJson(req));
    if (!parsed.success) {
      return json({ error: validationMessage(parsed.error) }, 400);
    }
    const draft = await ctx.repo.create(ctx.userId, ctx.email, parsed.data);
    return json(draft, 201);
  });
}

/** GET /api/drafts/:id */
export function getDraft(id: string, deps: DraftDeps) {
  return guard(async () => {
    const ctx = await context(deps);
    if (!ctx.ok) return ctx.response;
    const draft = isValidDraftId(id) ? await ctx.repo.get(ctx.userId, id) : null;
    return draft ? json(draft) : json({ error: "Draft not found" }, 404);
  });
}

/** PATCH /api/drafts/:id */
export function updateDraft(req: Request, id: string, deps: DraftDeps) {
  return guard(async () => {
    const ctx = await context(deps);
    if (!ctx.ok) return ctx.response;
    if (!isValidDraftId(id)) return json({ error: "Draft not found" }, 404);
    const parsed = updateDraftSchema.safeParse(await readJson(req));
    if (!parsed.success) {
      return json({ error: validationMessage(parsed.error) }, 400);
    }
    const draft = await ctx.repo.update(ctx.userId, id, parsed.data);
    return draft ? json(draft) : json({ error: "Draft not found" }, 404);
  });
}

/** DELETE /api/drafts/:id */
export function deleteDraft(id: string, deps: DraftDeps) {
  return guard(async () => {
    const ctx = await context(deps);
    if (!ctx.ok) return ctx.response;
    const removed = isValidDraftId(id) && (await ctx.repo.remove(ctx.userId, id));
    return removed ? json({ ok: true }) : json({ error: "Draft not found" }, 404);
  });
}
