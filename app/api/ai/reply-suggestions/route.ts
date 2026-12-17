import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/auth";
import { getGmail, mailErrorResponse } from "@/lib/gmail/client";
import { getThread } from "@/lib/gmail/messages";
import { AI_ATTEMPT_TIMEOUT_MS, getModels, isAiConfigured } from "@/lib/ai/model";
import { withFallback } from "@/lib/ai/fallback";
import { isValidThreadId } from "@/lib/ai/summarize";
import { suggestReplies } from "@/lib/ai/replies";

/**
 * POST /api/ai/reply-suggestions — body { threadId }
 * Returns { suggestions: [{ label, body }] }. Nothing is sent or saved here:
 * the user picks one, edits it in the compose window and decides.
 */
export async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => null)) as { threadId?: unknown } | null;
  if (!isValidThreadId(body?.threadId)) {
    return NextResponse.json({ error: "Invalid threadId" }, { status: 400 });
  }

  const session = await auth();
  if (!session?.user?.email) {
    return NextResponse.json(
      { error: "Session expired — please sign in again." },
      { status: 401 }
    );
  }
  if (!isAiConfigured()) {
    return NextResponse.json(
      { error: "AI is not configured (GOOGLE_API_KEY is missing)." },
      { status: 503 }
    );
  }

  let thread;
  try {
    thread = await getThread(await getGmail(), body.threadId);
  } catch (error) {
    return mailErrorResponse(error);
  }
  if (thread.messages.length === 0) {
    return NextResponse.json({ error: "Conversation not found" }, { status: 404 });
  }

  const user = { email: session.user.email, name: session.user.name };
  try {
    const suggestions = await withFallback(getModels(), ({ model }) =>
      suggestReplies(thread, user, model, { timeoutMs: AI_ATTEMPT_TIMEOUT_MS })
    );
    return NextResponse.json({ suggestions });
  } catch (error) {
    console.error("[ai] reply suggestions failed on every model:", error);
    return NextResponse.json(
      {
        error:
          "The AI service is busy right now, so no replies could be suggested. Please try again in a minute.",
      },
      { status: 503 }
    );
  }
}
