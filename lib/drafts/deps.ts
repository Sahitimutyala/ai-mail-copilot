import "server-only";
import { getDb, isFirestoreConfigured } from "@/lib/firebase/admin";
import { getSessionUser } from "@/lib/session-user";
import type { DraftDeps } from "./handlers";
import {
  firestoreDraftRepository,
  memoryDraftRepository,
  type DraftRepository,
} from "./repository";

/**
 * Picks the storage backend for draft history:
 *  - Firestore when the FIREBASE_* variables are set (the real thing)
 *  - an in-memory store when DRAFTS_BACKEND=memory, for trying the feature
 *    locally without a Firebase project. It's lost on restart and refused
 *    in production builds.
 *  - otherwise none: the API answers 503 and the UI explains the setup.
 */
const globalForDrafts = globalThis as unknown as {
  __memoryDrafts?: DraftRepository;
};

function getRepo(): DraftRepository | null {
  if (
    process.env.DRAFTS_BACKEND === "memory" &&
    process.env.NODE_ENV !== "production"
  ) {
    // Kept on globalThis so dev hot-reloads don't wipe it.
    globalForDrafts.__memoryDrafts ??= memoryDraftRepository();
    return globalForDrafts.__memoryDrafts;
  }
  if (!isFirestoreConfigured()) return null;
  return firestoreDraftRepository(getDb());
}

export const draftDeps: DraftDeps = { getUser: getSessionUser, getRepo };
