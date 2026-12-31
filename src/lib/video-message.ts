import { db } from "@/db";
import { messages, type Conversation } from "@/db/schema";
import { updateConversation } from "@/lib/data";
import type { AuthSession } from "@/lib/auth";
import { getModeInfo, type ModeInfo } from "@/lib/translate";
import { AUDIT_ACTIONS, recordAudit } from "@/lib/audit";

/**
 * Writes the signed-video message row after the bytes are safely in private
 * storage. Shared by the multipart (local/S3) route and the Cloudinary
 * finalization route so both apply identical consent and audit behaviour.
 */
export async function recordSignedVideoMessage(input: {
  session: AuthSession;
  conversation: Conversation;
  messageId: string;
  reference: string;
  mime: string;
  bytes: number;
  durationLabel: string | null;
  /** null keeps the conversation's current sharing setting. */
  videoSharingConsent: boolean | null;
  source: "cloudinary_direct" | "multipart";
}): Promise<{ mode: ModeInfo; sharedVideo: boolean }> {
  const mode = getModeInfo();
  const wantsSharing =
    input.videoSharingConsent === null
      ? input.conversation.videoSharingConsent
      : input.videoSharingConsent;

  if (wantsSharing !== input.conversation.videoSharingConsent) {
    await updateConversation(input.conversation.id, { videoSharingConsent: wantsSharing });
    await recordAudit({
      userId: input.session.user.id,
      organizationId: input.conversation.organizationId,
      action: AUDIT_ACTIONS.VIDEO_CONSENT_CHANGED,
      resourceType: "conversation",
      resourceId: input.conversation.id,
      metadata: { consent: wantsSharing, source: "message_send" },
    });
  }

  await db.insert(messages).values({
    id: input.messageId,
    conversationId: input.conversation.id,
    senderId: input.session.user.id,
    senderRole: "customer",
    messageType: "signed_video",
    status: "processing",
    originalVideoReference: input.reference,
    originalVideoMime: input.mime,
    originalVideoBytes: String(input.bytes),
    videoDurationLabel: input.durationLabel,
    processingConsent: true,
    sharedVideo: wantsSharing,
    translationStatus: "pending",
    translationMode: mode.mode,
    translationModel: mode.model,
  });

  await updateConversation(input.conversation.id, {});
  await recordAudit({
    userId: input.session.user.id,
    organizationId: input.conversation.organizationId,
    action: AUDIT_ACTIONS.MESSAGE_SENT,
    resourceType: "message",
    resourceId: input.messageId,
    metadata: {
      type: "signed_video",
      bytes: input.bytes,
      mime: input.mime,
      videoShared: wantsSharing,
      source: input.source,
    },
  });

  return { mode, sharedVideo: wantsSharing };
}
