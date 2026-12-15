import "server-only";
import { cert, getApp, getApps, initializeApp } from "firebase-admin/app";
import { getFirestore, type Firestore } from "firebase-admin/firestore";

/**
 * Server-side Firebase Admin connection.
 *
 * Credentials come from environment variables only (a service account's
 * project id, client email and private key) and never reach the browser.
 * The Admin SDK bypasses Firestore security rules, which is why every query
 * in lib/drafts/ is scoped to the signed-in user's own path, and why
 * firestore.rules denies all direct client access.
 */

const APP_NAME = "ai-mail-copilot";

export function isFirestoreConfigured(): boolean {
  return Boolean(
    process.env.FIREBASE_PROJECT_ID &&
      process.env.FIREBASE_CLIENT_EMAIL &&
      process.env.FIREBASE_PRIVATE_KEY
  );
}

/** Env files and Vercel store the key with literal "\n" — restore newlines. */
function privateKey(): string {
  return (process.env.FIREBASE_PRIVATE_KEY ?? "")
    .replace(/^"|"$/g, "")
    .replace(/\\n/g, "\n");
}

let db: Firestore | null = null;

export function getDb(): Firestore {
  if (db) return db;
  if (!isFirestoreConfigured()) {
    throw new Error("Firestore is not configured");
  }
  const app = getApps().some((a) => a.name === APP_NAME)
    ? getApp(APP_NAME)
    : initializeApp(
        {
          credential: cert({
            projectId: process.env.FIREBASE_PROJECT_ID,
            clientEmail: process.env.FIREBASE_CLIENT_EMAIL,
            privateKey: privateKey(),
          }),
        },
        APP_NAME
      );
  db = getFirestore(app);
  return db;
}
