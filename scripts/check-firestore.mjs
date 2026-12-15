// Checks the Firestore setup for AI draft history: connects with the
// FIREBASE_* variables from .env.local, then writes, reads, updates and
// deletes one test draft under users/setup-check/aiDrafts.
//
// Run: npm run check:firestore
import { cert, initializeApp } from "firebase-admin/app";
import { getFirestore, Timestamp } from "firebase-admin/firestore";

const { FIREBASE_PROJECT_ID, FIREBASE_CLIENT_EMAIL, FIREBASE_PRIVATE_KEY } = process.env;
if (!FIREBASE_PROJECT_ID || !FIREBASE_CLIENT_EMAIL || !FIREBASE_PRIVATE_KEY) {
  console.error("Missing FIREBASE_PROJECT_ID, FIREBASE_CLIENT_EMAIL or FIREBASE_PRIVATE_KEY in .env.local");
  process.exit(1);
}

const app = initializeApp({
  credential: cert({
    projectId: FIREBASE_PROJECT_ID,
    clientEmail: FIREBASE_CLIENT_EMAIL,
    privateKey: FIREBASE_PRIVATE_KEY.replace(/^"|"$/g, "").replace(/\\n/g, "\n"),
  }),
});
const db = getFirestore(app);
const col = db.collection("users").doc("setup-check").collection("aiDrafts");

try {
  const ref = col.doc();
  const now = Timestamp.now();
  await ref.set({ subject: "Setup check", body: "ok", prompt: "check", createdAt: now, updatedAt: now });
  console.log("✓ write");
  const snap = await ref.get();
  if (snap.data()?.subject !== "Setup check") throw new Error("read back a different value");
  console.log("✓ read");
  const list = await col.orderBy("createdAt", "desc").limit(5).get();
  if (!list.docs.some((d) => d.id === ref.id)) throw new Error("ordered list missed the test draft");
  console.log("✓ list newest first");
  await ref.update({ body: "edited", updatedAt: Timestamp.now() });
  console.log("✓ update");
  await ref.delete();
  console.log("✓ delete");
  console.log(`\nFirestore is ready for project "${FIREBASE_PROJECT_ID}".`);
  process.exit(0);
} catch (error) {
  console.error("\n✗ Firestore check failed:", error.message);
  if (/NOT_FOUND|database .* does not exist/i.test(error.message)) {
    console.error("  Create the Firestore database first: Firebase console → Firestore Database → Create database.");
  }
  if (/PERMISSION_DENIED/i.test(error.message)) {
    console.error("  The service account lacks access. Use a key from Project settings → Service accounts.");
  }
  process.exit(1);
}
