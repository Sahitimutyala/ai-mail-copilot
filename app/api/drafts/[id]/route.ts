import { draftDeps } from "@/lib/drafts/deps";
import { deleteDraft, getDraft, updateDraft } from "@/lib/drafts/handlers";

type Params = { params: Promise<{ id: string }> };

/** One AI draft from the signed-in user's history. */
export async function GET(_req: Request, { params }: Params) {
  return getDraft((await params).id, draftDeps);
}

export async function PATCH(req: Request, { params }: Params) {
  return updateDraft(req, (await params).id, draftDeps);
}

export async function DELETE(_req: Request, { params }: Params) {
  return deleteDraft((await params).id, draftDeps);
}
