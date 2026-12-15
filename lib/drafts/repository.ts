import type { Firestore, Timestamp } from "firebase-admin/firestore";
import type { AiDraft, AiDraftPatch, NewAiDraft } from "./schema";

/**
 * Storage for AI draft history. Every method takes the owner's id and only
 * ever touches that owner's documents, so ownership is enforced by the data
 * path itself: users/{userId}/aiDrafts/{draftId}.
 */
export interface DraftRepository {
  /** Newest first */
  list(userId: string, limit: number): Promise<AiDraft[]>;
  get(userId: string, id: string): Promise<AiDraft | null>;
  create(userId: string, ownerEmail: string, input: NewAiDraft): Promise<AiDraft>;
  update(userId: string, id: string, patch: AiDraftPatch): Promise<AiDraft | null>;
  remove(userId: string, id: string): Promise<boolean>;
}

/** What a Firestore document holds (timestamps are native Timestamps). */
interface DraftDoc extends Omit<AiDraft, "id" | "createdAt" | "updatedAt"> {
  ownerId: string;
  ownerEmail: string;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

function toDraft(id: string, doc: DraftDoc): AiDraft {
  return {
    id,
    to: doc.to ?? "",
    cc: doc.cc ?? "",
    subject: doc.subject ?? "",
    body: doc.body ?? "",
    prompt: doc.prompt ?? "",
    kind: doc.kind ?? "compose",
    replyTo: doc.replyTo ?? null,
    gmailDraftId: doc.gmailDraftId ?? null,
    createdAt: doc.createdAt.toDate().toISOString(),
    updatedAt: doc.updatedAt.toDate().toISOString(),
  };
}

export function firestoreDraftRepository(
  db: Firestore,
  now: () => Date = () => new Date()
): DraftRepository {
  const drafts = (userId: string) =>
    db.collection("users").doc(userId).collection("aiDrafts");

  // Imported lazily so this module can be loaded without the Admin SDK runtime.
  const ts = async (date: Date) =>
    (await import("firebase-admin/firestore")).Timestamp.fromDate(date);

  return {
    async list(userId, limit) {
      const snap = await drafts(userId)
        .orderBy("createdAt", "desc")
        .limit(limit)
        .get();
      return snap.docs.map((d) => toDraft(d.id, d.data() as DraftDoc));
    },

    async get(userId, id) {
      const snap = await drafts(userId).doc(id).get();
      return snap.exists ? toDraft(snap.id, snap.data() as DraftDoc) : null;
    },

    async create(userId, ownerEmail, input) {
      const ref = drafts(userId).doc();
      const stamp = await ts(now());
      const doc: DraftDoc = {
        ...input,
        ownerId: userId,
        ownerEmail,
        createdAt: stamp,
        updatedAt: stamp,
      };
      await ref.set(doc);
      return toDraft(ref.id, doc);
    },

    async update(userId, id, patch) {
      const ref = drafts(userId).doc(id);
      // Transaction: never "update" a document that doesn't exist (which
      // would otherwise throw) and return the merged result in one round.
      return db.runTransaction(async (tx) => {
        const snap = await tx.get(ref);
        if (!snap.exists) return null;
        const updatedAt = await ts(now());
        tx.update(ref, { ...patch, updatedAt });
        return toDraft(id, { ...(snap.data() as DraftDoc), ...patch, updatedAt });
      });
    },

    async remove(userId, id) {
      const ref = drafts(userId).doc(id);
      const snap = await ref.get();
      if (!snap.exists) return false;
      await ref.delete();
      return true;
    },
  };
}

/**
 * In-memory implementation with the same per-user isolation. Used by the
 * tests, and optionally for local development without a Firebase project
 * (DRAFTS_BACKEND=memory; never in production — see lib/drafts/deps.ts).
 */
export function memoryDraftRepository(
  now: () => Date = () => new Date()
): DraftRepository {
  const store = new Map<string, Map<string, AiDraft>>();
  let seq = 0;
  const bucket = (userId: string) => {
    if (!store.has(userId)) store.set(userId, new Map());
    return store.get(userId)!;
  };

  return {
    async list(userId, limit) {
      return [...bucket(userId).values()]
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id))
        .slice(0, limit);
    },
    async get(userId, id) {
      return bucket(userId).get(id) ?? null;
    },
    async create(userId, _ownerEmail, input) {
      seq += 1;
      const stamp = now().toISOString();
      const draft: AiDraft = {
        ...input,
        id: `mem${String(seq).padStart(6, "0")}`,
        createdAt: stamp,
        updatedAt: stamp,
      };
      bucket(userId).set(draft.id, draft);
      return draft;
    },
    async update(userId, id, patch) {
      const existing = bucket(userId).get(id);
      if (!existing) return null;
      const next = { ...existing, ...patch, updatedAt: now().toISOString() };
      bucket(userId).set(id, next);
      return next;
    },
    async remove(userId, id) {
      return bucket(userId).delete(id);
    },
  };
}
