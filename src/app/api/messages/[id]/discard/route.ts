import { eq } from "drizzle-orm";
import { db } from "@/db";
import { messages } from "@/db/schema";
import { assertSameOrigin, handleRouteError, HttpError, ok, param } from "@/lib/http";
import { getConversationForUser, getMessage } from "@/lib/data";
import { requireUser } from "@/lib/auth";
import { deleteVideo } from "@/lib/storage";
import { AUDIT_ACTIONS, recordAudit } from "@/lib/audit";

export const dynamic = "force-dynamic";

/** Discards an in-flight recording so the customer can re-record or type instead. */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    assertSameOrigin(req);
    const session = await requireUser();
    const { id } = await param<{ id: string }>(ctx);

    const message = await getMessage(id);
    if (!message) throw new HttpError("Message not found.", 404, "not_found");
    if (message.senderRole !== "customer") throw new HttpError("Not your message.", 403, "forbidden");
    if (message.status === "sent") {
      throw new HttpError("This message has already been sent and cannot be discarded.", 409, "already_sent");
    }

    const conversation = await getConversationForUser(message.conversationId, session.user.id);
    if (!conversation) throw new HttpError("Support request not found.", 404, "not_found");

    if (message.originalVideoReference) {
      await deleteVideo(message.originalVideoReference).catch(() => undefined);
    }
    await db.delete(messages).where(eq(messages.id, id));

    await recordAudit({
      userId: session.user.id,
      organizationId: conversation.organizationId,
      action: AUDIT_ACTIONS.MESSAGE_DISCARDED,
      resourceType: "message",
      resourceId: id,
      metadata: { hadVideo: Boolean(message.originalVideoReference) },
    });

    return ok({ ok: true });
  } catch (error) {
    return handleRouteError(error);
  }
}
