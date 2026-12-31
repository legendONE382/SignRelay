import { db } from "@/db";
import { auditRecords } from "@/db/schema";
import { newId } from "@/lib/ids";

/**
 * Append-only audit trail. Written server-side for every security-relevant
 * action. Failures are swallowed so an audit write can never break the user's
 * request, but they are surfaced in the server log.
 */
export async function recordAudit(input: {
  userId?: string | null;
  organizationId?: string | null;
  action: string;
  resourceType: string;
  resourceId?: string | null;
  metadata?: Record<string, unknown>;
}): Promise<void> {
  try {
    await db.insert(auditRecords).values({
      id: newId("aud"),
      userId: input.userId ?? null,
      organizationId: input.organizationId ?? null,
      action: input.action,
      resourceType: input.resourceType,
      resourceId: input.resourceId ?? null,
      metadata: input.metadata ?? {},
    });
  } catch (error) {
    console.error("[audit] failed to write audit record", {
      action: input.action,
      resourceType: input.resourceType,
      error: error instanceof Error ? error.message : String(error),
    });
  }
}

export const AUDIT_ACTIONS = {
  USER_REGISTERED: "user.registered",
  USER_LOGIN: "user.login",
  USER_LOGIN_FAILED: "user.login_failed",
  USER_LOGOUT: "user.logout",
  PROFILE_UPDATED: "user.profile_updated",
  PASSWORD_CHANGED: "user.password_changed",
  CONVERSATION_CREATED: "conversation.created",
  CONVERSATION_STATUS: "conversation.status_changed",
  CONVERSATION_ASSIGNED: "conversation.assigned",
  MESSAGE_SENT: "message.sent",
  MESSAGE_APPROVED: "message.approved",
  MESSAGE_DISCARDED: "message.discarded",
  VIDEO_CONSENT_CHANGED: "conversation.video_consent_changed",
  VIDEO_ACCESSED: "video.accessed",
  VIDEO_DENIED: "video.denied",
  VIDEO_UPLOAD_SIGNED: "video.upload_signed",
  VIDEO_UPLOAD_VERIFIED: "video.upload_verified",
  VIDEO_UPLOAD_REJECTED: "video.upload_rejected",
  TRANSLATION_STARTED: "translation.started",
  TRANSLATION_COMPLETED: "translation.completed",
  TRANSLATION_FAILED: "translation.failed",
  AGENT_INVITED: "invitation.created",
  INVITATION_ACCEPTED: "invitation.accepted",
} as const;
