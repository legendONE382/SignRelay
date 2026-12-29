import { requireUser } from "@/lib/auth";
import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { conversations, messages, translationApprovals } from "@/db/schema";
import {
  assertSameOrigin,
  clean,
  enforceRateLimit,
  handleRouteError,
  HttpError,
  ok,
  readJson,
} from "@/lib/http";
import { newId } from "@/lib/ids";
import { getConversationForUser } from "@/lib/data";
import { formatStamp } from "@/lib/labels";
import { AUDIT_ACTIONS, recordAudit } from "@/lib/audit";

export const dynamic = "force-dynamic";

const MAX_TEXT = 4000;

/**
 * The customer approves the final English text.
 *
 * Nothing reaches an agent's inbox without passing through here — an AI draft
 * is never sent automatically. The approval is written to its own table so the
 * record survives any later edit to the message row.
 */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    assertSameOrigin(req);
    const session = await requireUser();
    enforceRateLimit(req, `approve:${session.user.id}`, { limit: 60, windowMs: 60_000 });

    const { id } = await ctx.params;
    const body = await readJson<{ approvedText?: unknown }>(req);
    const approvedText = clean(body.approvedText);
    if (approvedText.length < 1 || approvedText.length > MAX_TEXT) {
      throw new HttpError(`The approved message must be between 1 and ${MAX_TEXT} characters.`);
    }

    const rows = await db.select().from(messages).where(eq(messages.id, id)).limit(1);
    const message = rows[0];
    if (!message) throw new HttpError("Message not found.", 404, "not_found");
    if (message.senderRole !== "customer") throw new HttpError("Not your message.", 403, "forbidden");

    const conversation = await getConversationForUser(message.conversationId, session.user.id);
    if (!conversation) throw new HttpError("Support request not found.", 404, "not_found");
    if (message.status === "sent" || message.status === "approved") throw new HttpError("This message has already been sent.", 409, "already_sent");
    if (message.messageType === "signed_video" && !message.draftTranslation) {
      throw new HttpError("There is no translation to approve for this message.", 409, "no_draft");
    }

    const now = new Date();
    await db
      .update(messages)
      .set({
        status: "approved",
        approvedText,
        messageText: approvedText,
        approvalTimestamp: now,
        translationStatus: message.draftTranslation ? "completed" : message.translationStatus,
        updatedAt: now,
      })
      .where(eq(messages.id, id));

    // First-class approval record (idempotent on message id).
    await db
      .delete(translationApprovals)
      .where(eq(translationApprovals.messageId, id));
    await db.insert(translationApprovals).values({
      id: newId("apr"),
      messageId: id,
      userId: session.user.id,
      approvedText,
      draftSnapshot: message.draftTranslation,
      model: message.translationModel,
      videoSharingConsent: message.sharedVideo,
      approvedAt: now,
    });

    await recordAudit({
      userId: session.user.id,
      organizationId: conversation.organizationId,
      action: AUDIT_ACTIONS.MESSAGE_APPROVED,
      resourceType: "message",
      resourceId: id,
      metadata: {
        edited: (message.draftTranslation ?? "").trim() !== approvedText.trim(),
        videoShared: message.sharedVideo,
      },
    });

    return ok({
      messageId: id,
      approvedAt: now.toISOString(),
      approvedAtLabel: formatStamp(now),
      sharedVideo: message.sharedVideo,
      conversationStatus: "waiting_for_agent",
      receipt: {
        messageId: id,
        draft: message.draftTranslation ?? "",
        approved: approvedText,
        model: message.translationModel ?? "unknown",
        mode: message.translationMode ?? "unknown",
        approvedAt: now.toISOString(),
        videoShared: message.sharedVideo,
      },
    });
  } catch (error) {
    return handleRouteError(error);
  }
}

