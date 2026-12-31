import {
  assertSameOrigin,
  enforceRateLimit,
  handleRouteError,
  HttpError,
  ok,
  readJson,
} from "@/lib/http";
import { requireUser } from "@/lib/auth";
import { getConversationForUser } from "@/lib/data";
import { newId } from "@/lib/ids";
import {
  cloudinaryConfig,
  createVideoUploadSignature,
} from "@/lib/cloudinary";
import { AUDIT_ACTIONS, recordAudit } from "@/lib/audit";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * Mints a short-lived signature for a direct browser-to-Cloudinary upload.
 *
 * The browser never sends the video through Vercel. The server decides the
 * message id, the Cloudinary public id and the ownership context; only those
 * exact parameters are signed. Nothing the client submits is passed through.
 */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    assertSameOrigin(req);
    const session = await requireUser();
    enforceRateLimit(req, `video-sign:${session.user.id}`, { limit: 30, windowMs: 60_000 });

    const { id: conversationId } = await ctx.params;
    const conversation = await getConversationForUser(conversationId, session.user.id);
    if (!conversation) throw new HttpError("Support request not found.", 404, "not_found");
    if (conversation.status === "resolved") {
      throw new HttpError(
        "This request has been resolved. Reopen it with the support agent before sending a new message.",
        409,
        "resolved",
      );
    }

    const body = await readJson<{ processingConsent?: unknown }>(req);
    if (body.processingConsent !== true) {
      throw new HttpError(
        "Consent is required before a recording can be processed by Sign-Speak's AI service.",
        403,
        "consent_required",
      );
    }

    const config = cloudinaryConfig();
    if (!config) {
      throw new HttpError(
        "Cloudinary video storage is not configured for this deployment.",
        503,
        "cloudinary_not_configured",
      );
    }

    const messageId = newId("msg");
    const signature = createVideoUploadSignature({
      config,
      organizationId: conversation.organizationId,
      conversationId,
      userId: session.user.id,
      messageId,
    });

    await recordAudit({
      userId: session.user.id,
      organizationId: conversation.organizationId,
      action: AUDIT_ACTIONS.VIDEO_UPLOAD_SIGNED,
      resourceType: "message",
      resourceId: messageId,
      metadata: { conversationId },
    });

    return ok(signature);
  } catch (error) {
    return handleRouteError(error);
  }
}
