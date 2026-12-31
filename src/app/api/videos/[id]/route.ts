import { eq } from "drizzle-orm";
import { db } from "@/db";
import { conversations, messages } from "@/db/schema";
import { contentTypeForReference, readVideo, signedPlaybackUrl } from "@/lib/storage";
import { handleRouteError, HttpError, param } from "@/lib/http";
import { getSession, isStaffFor } from "@/lib/auth";
import { AUDIT_ACTIONS, recordAudit } from "@/lib/audit";
import { decideVideoAccess } from "@/lib/video-access";

export const dynamic = "force-dynamic";

/**
 * The only way a recording leaves private storage.
 *
 *  - the owning customer may always watch their own recording
 *  - a staff member may only watch it when the customer's live, conversation
 *    level video-sharing consent is on
 *  - anyone else gets 404, so the existence of a file is not disclosed
 *
 * The stored reference is never returned in a response body, and there is no
 * permanent public URL for any recording.
 */
export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await param<{ id: string }>(ctx);
    const session = await getSession();

    const rows = await db.select().from(messages).where(eq(messages.id, id)).limit(1);
    const message = rows[0];
    if (!message || !message.originalVideoReference) {
      throw new HttpError("Recording not found.", 404, "not_found");
    }

    const conversationRows = await db
      .select()
      .from(conversations)
      .where(eq(conversations.id, message.conversationId))
      .limit(1);
    const conversation = conversationRows[0];
    if (!conversation) throw new HttpError("Recording not found.", 404, "not_found");

    const isOwner = Boolean(session && conversation.customerId === session.user.id);
    const staff = session ? await isStaffFor(session, conversation.organizationId) : false;

    const decision = decideVideoAccess(
      session ? { userId: session.user.id, isOwner, isStaff: staff } : null,
      {
        videoSharingConsent: conversation.videoSharingConsent,
        messageStatus: message.status,
        messageSenderRole: message.senderRole,
      },
    );

    if (!decision.allowed) {
      if (decision.reason === "sharing_consent_off" && session) {
        await recordAudit({
          userId: session.user.id,
          organizationId: conversation.organizationId,
          action: AUDIT_ACTIONS.VIDEO_DENIED,
          resourceType: "message",
          resourceId: id,
          metadata: { reason: "sharing_consent_off" },
        });
        return new Response(
          "The customer has not shared the original recording for this message.",
          { status: 403, headers: { "Content-Type": "text/plain; charset=utf-8" } },
        );
      }
      throw new HttpError("Recording not found.", 404, "not_found");
    }

    await recordAudit({
      userId: session!.user.id,
      organizationId: conversation.organizationId,
      action: AUDIT_ACTIONS.VIDEO_ACCESSED,
      resourceType: "message",
      resourceId: id,
      metadata: { viewer: decision.viewer },
    });

    // Cloudinary/S3: hand out a short-lived signed URL instead of proxying bytes.
    const signed = signedPlaybackUrl(message.originalVideoReference, 300);
    if (signed) {
      return new Response(null, { status: 302, headers: { Location: signed, "Cache-Control": "private, no-store" } });
    }

    const bytes = await readVideo(message.originalVideoReference);
    return new Response(new Uint8Array(bytes), {
      headers: {
        "Content-Type": contentTypeForReference(message.originalVideoReference),
        "Content-Length": String(bytes.byteLength),
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    return handleRouteError(error);
  }
}
