import { eq } from "drizzle-orm";
import { db } from "@/db";
import { conversations, messages } from "@/db/schema";
import {
  assertSameOrigin,
  clean,
  handleRouteError,
  HttpError,
  ok,
  param,
  readJson,
} from "@/lib/http";
import { newId } from "@/lib/ids";
import { getConversationForOrg, updateConversation } from "@/lib/data";
import { requireMembership } from "@/lib/auth";
import { AUDIT_ACTIONS, recordAudit } from "@/lib/audit";
import { createNotification } from "@/lib/data";

export const dynamic = "force-dynamic";

async function requireAgentForConversation(id: string) {
  const rows = await db.select().from(conversations).where(eq(conversations.id, id)).limit(1);
  const conversation = rows[0];
  if (!conversation) throw new HttpError("Conversation not found.", 404, "not_found");

  const { session, membership } = await requireMembership(conversation.organizationId, [
    "owner",
    "admin",
    "agent",
  ]);
  return { conversation, session, membership };
}

/** Agent reply in written English. */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    assertSameOrigin(req);
    const { id } = await param<{ id: string }>(ctx);
    const { conversation, session } = await requireAgentForConversation(id);

    const body = await readJson<{ text?: unknown }>(req);
    const text = clean(body.text);
    if (text.length < 1 || text.length > 4000) {
      throw new HttpError("Write a reply between 1 and 4000 characters.");
    }

    const messageId = newId("msg");
    await db.insert(messages).values({
      id: messageId,
      conversationId: id,
      senderId: session.user.id,
      senderRole: "agent",
      messageType: "text",
      status: "sent",
      messageText: text,
      sharedVideo: false,
      translationStatus: "skipped",
    });

    await updateConversation(id, {
      status: "waiting_for_customer",
      agentReadAt: new Date(),
      assignedAgentId: conversation.assignedAgentId ?? session.user.id,
    });

    await createNotification({
      userId: conversation.customerId,
      organizationId: conversation.organizationId,
      conversationId: id,
      type: "agent_reply",
      title: `Support replied · ${conversation.subject}`,
      body: text.slice(0, 160),
    });

    await recordAudit({
      userId: session.user.id,
      organizationId: conversation.organizationId,
      action: AUDIT_ACTIONS.MESSAGE_SENT,
      resourceType: "message",
      resourceId: messageId,
      metadata: { type: "agent_reply" },
    });

    return ok({ ok: true, status: "waiting_for_customer", messageId });
  } catch (error) {
    return handleRouteError(error);
  }
}

export { getConversationForOrg };
