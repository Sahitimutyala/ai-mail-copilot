import { NextRequest, NextResponse } from "next/server";
import { getGmail, mailErrorResponse } from "@/lib/gmail/client";
import { getThread } from "@/lib/gmail/messages";

/** GET /api/mail/threads/:id — the whole conversation as plain text */
export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const gmail = await getGmail();
    return NextResponse.json(await getThread(gmail, id));
  } catch (error) {
    return mailErrorResponse(error);
  }
}
