import { requireUser } from "@/lib/auth";
import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { conversations } from "@/db/schema";
import { assertSameOrigin, handleRouteError, HttpError, ok, readJson } from "@/lib/http";
import { getConversationForUser, updateConversation } from "@/lib/data";
import { AUDIT_ACTIONS, recordAudit } from "@/lib/audit";

export const dynamic = "force-dynamic";

/**
 * Second, separate consent control: whether the original recording is visible
 * to the support agent. Turning it off makes every recording in the request
 * inaccessible to the agent immediately (enforced on each video request).
 */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    assertSameOrigin(req);
    const session = await requireUser();
    const { id } = await ctx.params;

    const body = (await req.json().catch(() => null)) as { consent?: unknown } | null;
    const consent = body?.consent === true || body?.consent === false ? body.consent : null;
    if (consent === null) throw new HttpError("Pass consent: true or false.");

    const conversation = await getConversationForUser(id, session.user.id);
    if (!conversation) throw new HttpError("Support request not found.", 404, "not_found");

    await updateConversation(id, { videoSharingConsent: consent });

    await recordAudit({
      userId: session.user.id,
      organizationId: conversation.organizationId,
      action: AUDIT_ACTIONS.VIDEO_CONSENT_CHANGED,
      resourceType: "conversation",
      resourceId: id,
      metadata: { consent },
    });

    return ok({ consent });
  } catch (error) {
    return handleRouteError(error);
  }
}

