/**
 * Video authorization rules, kept as a pure function so the exact matrix is
 * unit-tested independently of the database.
 *
 *  - the owning customer may always watch their own recording
 *  - staff may only watch when the conversation's live video-sharing consent is
 *    on AND the message was actually sent by the customer
 *  - anyone else is treated as if the recording does not exist
 */

export type VideoViewer = {
  userId: string;
  isOwner: boolean;
  isStaff: boolean;
};

export type VideoAccessContext = {
  videoSharingConsent: boolean;
  messageStatus: string;
  messageSenderRole: string;
};

export type VideoAccessDecision =
  | { allowed: true; viewer: "customer" | "staff" }
  | { allowed: false; reason: "anonymous" | "hidden" | "sharing_consent_off" };

export function decideVideoAccess(
  viewer: VideoViewer | null,
  context: VideoAccessContext,
): VideoAccessDecision {
  if (!viewer) return { allowed: false, reason: "anonymous" };
  if (viewer.isOwner) return { allowed: true, viewer: "customer" };
  if (viewer.isStaff) {
    const allowed =
      context.videoSharingConsent &&
      context.messageStatus === "sent" &&
      context.messageSenderRole === "customer";
    return allowed
      ? { allowed: true, viewer: "staff" }
      : { allowed: false, reason: "sharing_consent_off" };
  }
  return { allowed: false, reason: "hidden" };
}
