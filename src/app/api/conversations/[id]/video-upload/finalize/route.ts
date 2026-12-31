import {
  assertSameOrigin,
  clean,
  enforceRateLimit,
  handleRouteError,
  HttpError,
  ok,
  readJson,
} from "@/lib/http";
import { requireUser } from "@/lib/auth";
import { getConversationForUser, getMessage } from "@/lib/data";
import {
  assetBelongsTo,
  cloudinaryConfig,
  cloudinaryPublicId,
  deleteCloudinaryAsset,
  fetchCloudinaryAsset,
  verifyCloudinaryUpload,
  type CloudinaryAsset,
  type ExpectedOwnership,
} from "@/lib/cloudinary";
import { recordSignedVideoMessage } from "@/lib/video-message";
import { AUDIT_ACTIONS, recordAudit } from "@/lib/audit";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const MESSAGE_ID = /^msg_[a-z0-9]{8,40}$/;

/**
 * Finalizes a direct Cloudinary upload.
 *
 * Everything the browser reports is treated as a claim: the asset is looked up
 * through Cloudinary's authenticated Admin API and checked for public id,
 * delivery type, resource type, format, size and ownership metadata before the
 * message row is written. Assets that fail verification are deleted only when
 * their metadata proves they belong to this upload request.
 */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    assertSameOrigin(req);
    const session = await requireUser();
    enforceRateLimit(req, `video-finalize:${session.user.id}`, { limit: 60, windowMs: 60_000 });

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

    const body = await readJson<{
      messageId?: unknown;
      publicId?: unknown;
      processingConsent?: unknown;
      videoSharingConsent?: unknown;
      durationLabel?: unknown;
    }>(req);

    if (body.processingConsent !== true) {
      throw new HttpError(
        "Consent is required before a recording can be processed by Sign-Speak's AI service.",
        403,
        "consent_required",
      );
    }

    const messageId = clean(body.messageId);
    if (!MESSAGE_ID.test(messageId)) {
      throw new HttpError("The upload reference is not valid.", 400, "invalid_message");
    }

    const expectedPublicId = cloudinaryPublicId(conversationId, messageId);
    if (clean(body.publicId) !== expectedPublicId) {
      throw new HttpError(
        "The uploaded recording does not match this upload request.",
        400,
        "asset_mismatch",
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

    const existing = await getMessage(messageId);
    if (existing) {
      if (
        existing.conversationId === conversationId &&
        existing.senderRole === "customer" &&
        existing.originalVideoReference?.startsWith("cloudinary:")
      ) {
        return ok({
          messageId,
          kind: "signed_video",
          bytes: Number(existing.originalVideoBytes ?? 0),
          idempotent: true,
        });
      }
      throw new HttpError("That upload reference is already in use.", 409, "duplicate_message");
    }

    const expected: ExpectedOwnership = {
      publicId: expectedPublicId,
      conversationId,
      messageId,
      userId: session.user.id,
      organizationId: conversation.organizationId,
    };

    let asset: CloudinaryAsset;
    try {
      asset = await fetchCloudinaryAsset(config, expectedPublicId);
    } catch (error) {
      await recordAudit({
        userId: session.user.id,
        organizationId: conversation.organizationId,
        action: AUDIT_ACTIONS.VIDEO_UPLOAD_REJECTED,
        resourceType: "message",
        resourceId: messageId,
        metadata: { reason: "asset_not_found" },
      });
      throw error;
    }

    let verified: { format: string; bytes: number; mime: string };
    try {
      verified = verifyCloudinaryUpload(asset, expected);
    } catch (error) {
      await recordAudit({
        userId: session.user.id,
        organizationId: conversation.organizationId,
        action: AUDIT_ACTIONS.VIDEO_UPLOAD_REJECTED,
        resourceType: "message",
        resourceId: messageId,
        metadata: {
          reason: error instanceof HttpError ? error.code ?? "verification_failed" : "verification_failed",
        },
      });
      if (assetBelongsTo(asset, expected)) {
        await deleteCloudinaryAsset(config, expectedPublicId).catch(() => undefined);
      }
      throw error;
    }

    const reference = `cloudinary:${expectedPublicId}.${verified.format}`;
    const durationLabel = clean(body.durationLabel).slice(0, 16) || null;

    let result;
    try {
      result = await recordSignedVideoMessage({
        session,
        conversation,
        messageId,
        reference,
        mime: verified.mime,
        bytes: verified.bytes,
        durationLabel,
        videoSharingConsent:
          typeof body.videoSharingConsent === "boolean" ? body.videoSharingConsent : null,
        source: "cloudinary_direct",
      });
    } catch (error) {
      // The bytes are already in Cloudinary but the message could not be
      // recorded — remove the orphaned asset.
      await deleteCloudinaryAsset(config, expectedPublicId).catch(() => undefined);
      throw error;
    }

    await recordAudit({
      userId: session.user.id,
      organizationId: conversation.organizationId,
      action: AUDIT_ACTIONS.VIDEO_UPLOAD_VERIFIED,
      resourceType: "message",
      resourceId: messageId,
      metadata: { bytes: verified.bytes, format: verified.format, mime: verified.mime },
    });

    return ok({
      messageId,
      kind: "signed_video",
      bytes: verified.bytes,
      mode: result.mode.mode,
      modeLabel: result.mode.label,
      modeReason: result.mode.reason,
    });
  } catch (error) {
    return handleRouteError(error);
  }
}
