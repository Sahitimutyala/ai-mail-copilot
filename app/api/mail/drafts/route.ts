import { NextRequest, NextResponse } from "next/server";
import { getGmail, mailErrorResponse } from "@/lib/gmail/client";
import { buildMime, toRaw } from "@/lib/gmail/mime";

interface DraftBody {
  to?: string;
  cc?: string;
  subject?: string;
  body?: string;
  /** Present when replying, so the Gmail draft sits in the right thread */
  threadId?: string;
  inReplyTo?: string;
  references?: string;
  /** Set to update an existing Gmail draft instead of creating a new one */
  gmailDraftId?: string;
}

/**
 * POST /api/mail/drafts: saves the compose card as a real Gmail draft
 * (visible in Gmail's Drafts folder) through the Gmail API. Separate from
 * the Firestore AI history, which only keeps the app's own record.
 */
export async function POST(req: NextRequest) {
  try {
    const payload = (await req.json()) as DraftBody;
    const gmail = await getGmail();
    const raw = toRaw(
      buildMime({
        to: payload.to ?? "",
        cc: payload.cc || undefined,
        subject: payload.subject ?? "",
        body: payload.body ?? "",
        inReplyTo: payload.inReplyTo,
        references: payload.references,
      })
    );
    const message = { raw, threadId: payload.threadId };

    if (payload.gmailDraftId) {
      try {
        const res = await gmail.users.drafts.update({
          userId: "me",
          id: payload.gmailDraftId,
          requestBody: { id: payload.gmailDraftId, message },
        });
        return NextResponse.json({ gmailDraftId: res.data.id });
      } catch (error) {
        // Deleted or sent from Gmail in the meantime: fall through and create a new one.
        const e = error as { code?: unknown; status?: unknown };
        if (e.status !== 404 && Number(e.code) !== 404) throw error;
      }
    }

    const res = await gmail.users.drafts.create({
      userId: "me",
      requestBody: { message },
    });
    return NextResponse.json({ gmailDraftId: res.data.id }, { status: 201 });
  } catch (error) {
    return mailErrorResponse(error);
  }
}
