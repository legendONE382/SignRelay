import { requireUser } from "@/lib/auth";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { conversations, messages } from "@/db/schema";
import {
  assertSameOrigin,
  clean,
  enforceRateLimit,
  handleRouteError,
  HttpError,
  ok,
  readJson,
} from "@/lib/http";
import { newId } from "@/lib/ids";
import { getConversationForUser } from "@/lib/data";
import {
  ALLOWED_VIDEO_MIMES,
  MAX_VIDEO_BYTES,
  saveVideo,
  storageBackend,
  videoReferenceFor,
} from "@/lib/storage";
import { AUDIT_ACTIONS, recordAudit } from "@/lib/audit";
import { recordSignedVideoMessage } from "@/lib/video-message";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const MAX_TEXT = 4000;

async function requireOwnedConversation(conversationId: string) {
  const session = await requireUser();
  const conversation = await getConversationForUser(conversationId, session.user.id);
  if (!conversation) throw new HttpError("Support request not found.", 404, "not_found");
  if (conversation.status === "resolved") {
    throw new HttpError(
      "This request has been resolved. Reopen it with the support agent before sending a new message.",
      409,
      "resolved",
    );
  }
  return { session, conversation };
}

/** Text alternative — used when the customer cannot or prefers not to record. */
async function handleText(req: Request, conversationId: string, userId: string) {
  const { conversation } = await requireOwnedConversation(conversationId);
  const body = await readJson<{ text?: unknown }>(req);
  const text = clean(body.text);
  if (text.length < 1 || text.length > MAX_TEXT) {
    throw new HttpError(`Write a message between 1 and ${MAX_TEXT} characters.`);
  }

  const id = newId("msg");
  await db.insert(messages).values({
    id,
    conversationId,
    senderId: userId,
    senderRole: "customer",
    messageType: "text",
    status: "approved",
    messageText: text,
    approvedText: text,
    sharedVideo: false,
    translationStatus: "skipped",
    approvalTimestamp: new Date(),
  });

  await recordAudit({
    userId,
    organizationId: conversation.organizationId,
    action: AUDIT_ACTIONS.MESSAGE_APPROVED,
    resourceType: "message",
    resourceId: id,
    metadata: { type: "text" },
  });

  return ok({ messageId: id, kind: "text" as const });
}

async function notifyAgentsOfCustomerMessage(
  conversationId: string,
  organizationId: string,
  excerpt: string,
) {
  try {
    const { createNotification, listAgents } = await import("@/lib/data");
    const agents = await listAgents(organizationId);
    const conversation = await db
      .select({ subject: conversations.subject, name: conversations.customerName })
      .from(conversations)
      .where(eq(conversations.id, conversationId))
      .limit(1);
    const title = conversation[0]?.subject ?? "New customer message";
    await Promise.all(
      agents.map((agent) =>
        createNotification({
          userId: agent.id,
          organizationId,
          conversationId,
          type: "new_customer_message",
          title: `New message · ${title}`,
          body: excerpt.slice(0, 160),
        }),
      ),
    );
  } catch {
    /* notifications must never block a send */
  }
}

/** Signed video — stored privately, then the customer starts a translation. */
async function handleVideo(req: Request, conversationId: string) {
  const { session, conversation } = await requireOwnedConversation(conversationId);

  if (storageBackend() === "cloudinary" && process.env.NODE_ENV === "production") {
    // Serverless request bodies cannot carry a 200 MB recording; the browser
    // uploads straight to Cloudinary with a signature instead. Development keeps
    // the multipart route so the local journey test can exercise it.
    throw new HttpError(
      "Videos must be uploaded directly to Cloudinary. Request an upload signature first.",
      409,
      "direct_upload_required",
    );
  }

  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    throw new HttpError("The upload was not received as multipart form data.");
  }

  const consent = String(form.get("processingConsent") ?? "") === "true";
  if (!consent) {
    throw new HttpError(
      "Consent is required before a recording can be processed by Sign-Speak's AI service.",
      403,
      "consent_required",
    );
  }

  const file = form.get("file");
  if (!(file instanceof File) || file.size === 0) {
    throw new HttpError("Add a recorded video or choose a video file to upload.");
  }
  const mime = (file.type || "").split(";")[0].trim().toLowerCase();
  if (!ALLOWED_VIDEO_MIMES.includes(mime)) {
    throw new HttpError(
      `Unsupported video format (${mime || "unknown"}). Use MP4, WebM or QuickTime (.mov).`,
      415,
      "unsupported_media",
    );
  }
  if (file.size > MAX_VIDEO_BYTES) {
    throw new HttpError("That recording is larger than 200 MB. Please record a shorter clip.", 413, "too_large");
  }

  const id = newId("msg");
  const reference = videoReferenceFor(conversation.id, id, mime);
  if (!reference) throw new HttpError("Unsupported video format.", 415, "unsupported_media");

  const bytes = Buffer.from(await file.arrayBuffer());
  if (bytes.byteLength === 0) throw new HttpError("The uploaded file is empty.", 400, "empty_file");
  await saveVideo(reference, bytes);

  const durationLabel = clean(form.get("durationLabel")) || null;

  // Second, separate consent choice recorded at the moment of sending.
  const sharingChoice = form.get("videoSharingConsent");
  const result = await recordSignedVideoMessage({
    session,
    conversation,
    messageId: id,
    reference,
    mime,
    bytes: file.size,
    durationLabel,
    videoSharingConsent: sharingChoice === null ? null : sharingChoice === "true",
    source: "multipart",
  });

  return ok({
    messageId: id,
    kind: "signed_video" as const,
    bytes: file.size,
    mode: result.mode.mode,
    modeLabel: result.mode.label,
    modeReason: result.mode.reason,
  });
}

export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    assertSameOrigin(req);
    const { id: conversationId } = await ctx.params;
    const session = await requireUser();
    enforceRateLimit(req, `msg:create:${session.user.id}`, { limit: 60, windowMs: 60_000 });

    const contentType = req.headers.get("content-type") ?? "";
    if (contentType.includes("multipart/form-data")) {
      return await handleVideo(req, conversationId);
    }
    return await handleText(req, conversationId, session.user.id);
  } catch (error) {
    return handleRouteError(error);
  }
}

