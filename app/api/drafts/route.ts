import { draftDeps } from "@/lib/drafts/deps";
import { createDraft, listDrafts } from "@/lib/drafts/handlers";

/** AI draft history (Firestore). GET lists and searches; POST saves one. */
export function GET(req: Request) {
  return listDrafts(req, draftDeps);
}

export function POST(req: Request) {
  return createDraft(req, draftDeps);
}
