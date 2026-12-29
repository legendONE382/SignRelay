import { eq } from "drizzle-orm";
import { db } from "@/db";
import { conversations, messages } from "@/db/schema";
import {
  assertSameOrigin,
  handleRouteError,
  HttpError,
  ok,
  param,
  readJson,
} from "@/lib/http";
import { CONVERSATION_STATUSES, type ConversationStatus } from "@/db/schema";
import { requireMembership } from "@/lib/auth";
import { createNotification, updateConversation } from "@/lib/data";
import { AUDIT_ACTIONS, recordAudit } from "@/lib/audit";

export const dynamic = "force-dynamic";

async function requireAgentForConversation(id: string) {
  const rows = await db.select().from(conversations).where(eq(conversations.id, id)).limit(1);
  const conversation = rows[0];
  if (!conversation) throw new HttpError("Conversation not found.", 404, "not_found");
  const { session } = await requireMembership(conversation.organizationId, [
    "owner",
    "admin",
    "agent",
  ]);
  return { conversation, session };
}

export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    assertSameOrigin(req);
    const { id } = await param<{ id: string }>(ctx);
    const { conversation, session } = await requireAgentForConversation(id);

    const body = await readJson<{ status?: unknown }>(req);
    const status = typeof body.status === "string" ? (body.status as ConversationStatus) : "";
    if (!(CONVERSATION_STATUSES as readonly string[]).includes(status)) {
      throw new HttpError("Unknown conversation status.");
    }

    await updateConversation(id, { status, agentReadAt: new Date() });

    if (status === "resolved") {
      await createNotification({
        userId: conversation.customerId,
        organizationId: conversation.organizationId,
        conversationId: id,
        type: "conversation_resolved",
        title: `Request resolved · ${conversation.subject}`,
        body: "You can reopen it by replying.",
      });
    } else if (status === "waiting_for_agent" && conversation.status === "resolved") {
      await createNotification({
        userId: conversation.customerId,
        organizationId: conversation.organizationId,
        conversationId: id,
        type: "conversation_reopened",
        title: `Request reopened · ${conversation.subject}`,
      });
    }

    await recordAudit({
      userId: session.user.id,
      organizationId: conversation.organizationId,
      action: AUDIT_ACTIONS.CONVERSATION_STATUS,
      resourceType: "conversation",
      resourceId: id,
      metadata: { from: conversation.status, to: status },
    });

    return ok({ ok: true, status });
  } catch (error) {
    return handleRouteError(error);
  }
}

/** Assignment is a separate, audited action so ownership changes are traceable. */
export async function PATCH(req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    assertSameOrigin(req);
    const { id } = await param<{ id: string }>(ctx);
    const { conversation, session } = await requireAgentForConversation(id);

    const body = await readJson<{ assignedAgentId?: unknown; priority?: unknown }>(req);
    const patch: Partial<typeof conversations.$inferInsert> = {};

    if ("assignedAgentId" in body) {
      const agentId = body.assignedAgentId === null ? null : cleanish(body.assignedAgentId);
      patch.assignedAgentId = agentId || null;
    }
    if (body.priority !== undefined) {
      const priority = cleanish(body.priority);
      if (!["low", "normal", "high", "urgent"].includes(priority)) {
        throw new HttpError("Unknown priority.");
      }
      patch.priority = priority;
    }
    if (Object.keys(patch).length === 0) throw new HttpError("Nothing to update.");

    await updateConversation(id, patch);

    if (patch.assignedAgentId && patch.assignedAgentId !== conversation.assignedAgentId) {
      await createNotification({
        userId: patch.assignedAgentId,
        organizationId: conversation.organizationId,
        conversationId: id,
        type: "assigned",
        title: `Assigned · ${conversation.subject}`,
        body: `From ${conversation.customerName}`,
      });
    }

    await recordAudit({
      userId: session.user.id,
      organizationId: conversation.organizationId,
      action: AUDIT_ACTIONS.CONVERSATION_ASSIGNED,
      resourceType: "conversation",
      resourceId: id,
      metadata: patch as Record<string, unknown>,
    });

    return ok({ ok: true, ...patch });
  } catch (error) {
    return handleRouteError(error);
  }
}

function cleanish(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}
