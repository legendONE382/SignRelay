import { eq } from "drizzle-orm";
import { db } from "@/db";
import { messages, translationJobs } from "@/db/schema";
import {
  assertSameOrigin,
  handleRouteError,
  HttpError,
  ok,
  readJson,
  enforceRateLimit,
} from "@/lib/http";
import { newId, newIdempotencyKey } from "@/lib/ids";
import { getConversationForUser, getMessage } from "@/lib/data";
import { requireUser } from "@/lib/auth";
import { getModeInfo } from "@/lib/translate";
import { AUDIT_ACTIONS, recordAudit } from "@/lib/audit";

export const dynamic = "force-dynamic";

/**
 * Starts (or resumes) the IRIS 5 job for a recorded message.
 *
 * Idempotent by design: a repeated click returns the job that already exists
 * for this message instead of creating — and billing — a second one. A failed
 * job is reset in place with a fresh idempotency key so a deliberate retry works
 * while an accidental double click does not duplicate anything.
 */
export async function POST(req: Request) {
  try {
    assertSameOrigin(req);
    const session = await requireUser();
    enforceRateLimit(req, `translate:${session.user.id}`, { limit: 30, windowMs: 60_000 });

    const body = (await req.json().catch(() => null)) as { messageId?: unknown } | null;
    const messageId = typeof body?.messageId === "string" ? body.messageId : "";
    if (!messageId) throw new HttpError("Missing messageId.");

    const message = await getMessage(messageId);
    if (!message) throw new HttpError("Recording not found.", 404, "not_found");
    if (message.senderRole !== "customer") throw new HttpError("Not your message.", 403, "forbidden");

    const conversation = await getConversationForUser(message.conversationId, session.user.id);
    if (!conversation) throw new HttpError("Support request not found.", 404, "not_found");
    if (!message.originalVideoReference) {
      throw new HttpError("This message has no recorded video attached.", 409, "no_video");
    }
    if (!message.processingConsent) {
      throw new HttpError(
        "Processing consent has not been given for this recording.",
        403,
        "consent_required",
      );
    }

    const mode = getModeInfo();
    if (mode.mode === "iris" && !mode.apiKeyPresent) {
      // Live mode was requested but the key is missing: fail loudly, never fall
      // back to a sample transcript behind the user's back.
      throw new HttpError(
        "Live IRIS 5 mode is enabled but SIGN_SPEAK_API_KEY is not configured. Add the key or set SIGNRELAY_DEMO_MODE=true.",
        503,
        "provider_not_configured",
      );
    }

    const existing = await db
      .select()
      .from(translationJobs)
      .where(eq(translationJobs.messageId, messageId))
      .limit(1);
    const job = existing[0];

    if (job) {
      if (job.status === "failed") {
        await db
          .update(translationJobs)
          .set({
            status: "queued",
            stage: "preparing",
            idempotencyKey: newIdempotencyKey(),
            providerFileId: null,
            providerJobId: null,
            errorCode: null,
            errorMessage: null,
            providerRequestId: null,
            resultText: null,
            segments: null,
            attempts: 0,
            nextAttemptAt: null,
            startedAt: null,
            completedAt: null,
            updatedAt: new Date(),
          })
          .where(eq(translationJobs.id, job.id));
        await db
          .update(messages)
          .set({ status: "processing", translationStatus: "queued", updatedAt: new Date() })
          .where(eq(messages.id, messageId));
        await recordAudit({
          userId: session.user.id,
          organizationId: conversation.organizationId,
          action: AUDIT_ACTIONS.TRANSLATION_STARTED,
          resourceType: "translation_job",
          resourceId: job.id,
          metadata: { retry: true, mode: mode.mode },
        });
        return ok({ jobId: job.id, resumed: true, mode: mode.mode, modeLabel: mode.label });
      }

      // Already running or finished — never start a second job.
      return ok({ jobId: job.id, resumed: true, mode: mode.mode, modeLabel: mode.label });
    }

    const jobId = newId("trj");
    await db.insert(translationJobs).values({
      id: jobId,
      messageId,
      provider: "sign-speak",
      model: mode.model,
      status: "queued",
      stage: "preparing",
      idempotencyKey: newIdempotencyKey(),
      startedAt: new Date(),
    });

    await db
      .update(messages)
      .set({
        status: "processing",
        translationStatus: "queued",
        translationMode: mode.mode,
        translationModel: mode.model,
        translationJobId: jobId,
        updatedAt: new Date(),
      })
      .where(eq(messages.id, messageId));

    await recordAudit({
      userId: session.user.id,
      organizationId: conversation.organizationId,
      action: AUDIT_ACTIONS.TRANSLATION_STARTED,
      resourceType: "translation_job",
      resourceId: jobId,
      metadata: { mode: mode.mode, model: mode.model },
    });

    return ok({
      jobId,
      resumed: false,
      mode: mode.mode,
      modeLabel: mode.label,
      modeReason: mode.reason,
    });
  } catch (error) {
    return handleRouteError(error);
  }
}
