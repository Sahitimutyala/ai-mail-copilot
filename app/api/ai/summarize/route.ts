import { NextRequest, NextResponse } from "next/server";
import { getGmail, mailErrorResponse } from "@/lib/gmail/client";
import { getThread } from "@/lib/gmail/messages";
import { AI_ATTEMPT_TIMEOUT_MS, getModels, isAiConfigured } from "@/lib/ai/model";
import { withFallback } from "@/lib/ai/fallback";
import { isValidThreadId, summarizeThread } from "@/lib/ai/summarize";

/**
 * POST /api/ai/summarize — body { threadId }
 * Loads the conversation from Gmail (as the signed-in user), then asks
 * Gemini for a short summary. Nothing is stored.
 */
export async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => null)) as { threadId?: unknown } | null;
  if (!isValidThreadId(body?.threadId)) {
    return NextResponse.json({ error: "Invalid threadId" }, { status: 400 });
  }
  if (!isAiConfigured()) {
    return NextResponse.json(
      { error: "AI is not configured (GOOGLE_API_KEY is missing)." },
      { status: 503 }
    );
  }

  // 1. Gmail: getGmail() fails with 401 when signed out, so the AI
  //    is never called for anonymous requests.
  let thread;
  try {
    thread = await getThread(await getGmail(), body.threadId);
  } catch (error) {
    return mailErrorResponse(error);
  }
  if (thread.messages.length === 0) {
    return NextResponse.json({ error: "Conversation not found" }, { status: 404 });
  }

  // 2. Gemini: try each model, each with a time limit.
  try {
    const summary = await withFallback(getModels(), ({ model }) =>
      summarizeThread(thread, model, { timeoutMs: AI_ATTEMPT_TIMEOUT_MS })
    );
    return NextResponse.json(summary);
  } catch (error) {
    console.error("[ai] summarize failed on every model:", error);
    return NextResponse.json(
      {
        error:
          "The AI service is busy right now, so the summary couldn't be made. Please try again in a minute.",
      },
      { status: 503 }
    );
  }
}
