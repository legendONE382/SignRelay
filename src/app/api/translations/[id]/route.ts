import { eq } from "drizzle-orm";
import { db } from "@/db";
import { messages, translationJobs } from "@/db/schema";
import { handleRouteError, HttpError, ok, param } from "@/lib/http";
import { getConversationForUser, getMessage, updateMessage } from "@/lib/data";
import { getSession } from "@/lib/auth";
import { readVideo } from "@/lib/storage";
import { getModeInfo, getTranslationService, TranslateError, type JobState } from "@/lib/translate";
import { AUDIT_ACTIONS, recordAudit } from "@/lib/audit";
import { createNotification } from "@/lib/data";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

const STAGE_NOTES: Record<string, string> = {
  preparing: "Preparing your video…",
  uploading: "Uploading securely…",
  checking_media: "Sign-Speak is checking the uploaded media…",
  submitting: "Sending your video to IRIS 5…",
  recognising: "IRIS 5 is recognising your signs…",
};

/**
 * Advances the translation job by exactly one server-side step and returns the
 * current state. The client polls this, so the visible progress list is driven
 * by real persisted job state rather than an invented percentage.
 *
 * Transient provider failures (network, 429, 5xx) are retried with exponential
 * backoff recorded on the job; permanent failures (4xx, unsupported media) end
 * the job with the provider's error code preserved.
 */
export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await param<{ id: string }>(ctx);
    const session = await getSession();
    if (!session) throw new HttpError("Sign in to continue.", 401, "unauthenticated");

    const jobRows = await db
      .select()
      .from(translationJobs)
      .where(eq(translationJobs.id, id))
      .limit(1);
    const job = jobRows[0];
    if (!job) throw new HttpError("Translation job not found.", 404, "not_found");

    const message = await getMessage(job.messageId);
    if (!message) throw new HttpError("Recording not found.", 404, "not_found");

    const conversation = await getConversationForUser(message.conversationId, session.user.id);
    if (!conversation) throw new HttpError("Support request not found.", 404, "not_found");

    const mode = getModeInfo();
    const base = {
      jobId: job.id,
      status: job.status,
      mode: mode.mode,
      modeLabel: mode.label,
      modeReason: mode.reason,
      model: job.model,
      provider: job.provider,
      attempts: job.attempts,
    };

    const terminal = ["completed", "failed", "canceled"].includes(job.status);
    if (terminal) {
      return ok({
        ...base,
        stage: job.stage,
        terminal: true,
        outcome: job.status,
        text: job.resultText,
        segments: job.segments,
        error: job.errorMessage,
        errorCode: job.errorCode,
      });
    }

    // Respect a backoff window set by a previous transient failure.
    if (job.nextAttemptAt && job.nextAttemptAt.getTime() > Date.now()) {
      return ok({
        ...base,
        stage: job.stage,
        terminal: false,
        outcome: "processing",
        note: `Retrying shortly (attempt ${job.attempts + 1})…`,
      });
    }

    const state: JobState = {
      status: job.status as JobState["status"],
      stage: job.stage as JobState["stage"],
      stageEnteredAt: job.stageEnteredAt.getTime(),
      fileId: job.providerFileId,
      translationId: job.providerJobId,
      idempotencyKey: job.idempotencyKey,
      attempts: job.attempts,
      errorCode: job.errorCode,
      errorMessage: job.errorMessage,
    };

    try {
      if (!message.originalVideoReference) {
        throw new TranslateError("The stored recording could not be found.", {
          retryable: false,
          code: "missing_video",
        });
      }
      const bytes = await readVideo(message.originalVideoReference);

      const result = await service(mode).advance(state, {
        bytes,
        mimeType: message.originalVideoMime ?? "video/webm",
        filename: `signrelay-${message.id}`,
        hint: conversation.issueCategory,
      });

      const next = result.state;
      const patch = {
        status: next.status,
        stage: next.stage,
        stageEnteredAt:
          next.stage === job.stage && next.status === job.status
            ? job.stageEnteredAt
            : new Date(),
        providerFileId: next.fileId,
        providerJobId: next.translationId,
        attempts: next.attempts,
        errorCode: next.errorCode,
        errorMessage: next.errorMessage,
        updatedAt: new Date(),
      };

      if (next.status === "completed" && result.text) {
        await db
          .update(translationJobs)
          .set({
            ...patch,
            resultText: result.text,
            segments: result.segments ?? [],
            completedAt: new Date(),
          })
          .where(eq(translationJobs.id, job.id));
        await updateMessage(message.id, {
          status: "awaiting_review",
          translationStatus: "completed",
          draftTranslation: result.text,
        });

        await createNotification({
          userId: session.user.id,
          organizationId: conversation.organizationId,
          conversationId: conversation.id,
          type: "translation_completed",
          title: "Your translation is ready for review",
          body: conversation.subject,
        });
        await recordAudit({
          userId: session.user.id,
          organizationId: conversation.organizationId,
          action: AUDIT_ACTIONS.TRANSLATION_COMPLETED,
          resourceType: "translation_job",
          resourceId: job.id,
          metadata: { mode: mode.mode, model: job.model },
        });

        return ok({
          ...base,
          status: "completed",
          attempts: next.attempts,
          stage: next.stage,
          terminal: true,
          outcome: "completed",
          text: result.text,
          segments: result.segments ?? [],
          note: result.note ?? "Your translation is ready.",
        });
      }

      if (next.status === "failed" || next.status === "canceled") {
        const reason = next.errorMessage ?? "Translation failed.";
        await db
          .update(translationJobs)
          .set({ ...patch, completedAt: new Date() })
          .where(eq(translationJobs.id, job.id));
        await updateMessage(message.id, {
          status: "failed",
          translationStatus: next.status,
        });

        await createNotification({
          userId: session.user.id,
          organizationId: conversation.organizationId,
          conversationId: conversation.id,
          type: "translation_failed",
          title: "We could not translate your recording",
          body: reason,
        });
        await recordAudit({
          userId: session.user.id,
          organizationId: conversation.organizationId,
          action: AUDIT_ACTIONS.TRANSLATION_FAILED,
          resourceType: "translation_job",
          resourceId: job.id,
          metadata: { code: next.errorCode, message: reason },
        });

        return ok({
          ...base,
          status: next.status,
          attempts: next.attempts,
          stage: next.stage,
          terminal: true,
          outcome: next.status,
          error: reason,
          errorCode: next.errorCode,
        });
      }

      await db.update(translationJobs).set(patch).where(eq(translationJobs.id, job.id));
      await updateMessage(message.id, { translationStatus: next.status });

      return ok({
        ...base,
        attempts: next.attempts,
        stage: next.stage,
        terminal: false,
        outcome: "processing",
        note: result.note ?? STAGE_NOTES[next.stage] ?? "Working…",
        warning: result.warning ?? null,
      });
    } catch (error) {
      if (error instanceof TranslateError && error.retryable) {
        const attempts = job.attempts + 1;
        const delayMs = Math.min(30_000, 1000 * 2 ** Math.min(attempts, 5));
        await db
          .update(translationJobs)
          .set({
            attempts,
            errorCode: error.code || "transient",
            errorMessage: error.message,
            nextAttemptAt: new Date(Date.now() + delayMs),
            updatedAt: new Date(),
          })
          .where(eq(translationJobs.id, job.id));

        return ok({
          ...base,
          attempts,
          stage: job.stage,
          terminal: false,
          outcome: "processing",
          warning: error.message,
          note: `A temporary problem occurred — retrying in ${Math.round(delayMs / 1000)}s…`,
        });
      }

      const reason =
        error instanceof TranslateError
          ? error.message
          : error instanceof Error
            ? error.message
            : "Translation failed.";
      const code = error instanceof TranslateError ? error.code : "internal_error";

      await db
        .update(translationJobs)
        .set({
          status: "failed",
          stage: "failed",
          stageEnteredAt: new Date(),
          errorCode: code,
          errorMessage: reason,
          completedAt: new Date(),
          updatedAt: new Date(),
        })
        .where(eq(translationJobs.id, job.id));
      await updateMessage(message.id, { status: "failed", translationStatus: "failed" });

      await createNotification({
        userId: session.user.id,
        organizationId: conversation.organizationId,
        conversationId: conversation.id,
        type: "translation_failed",
        title: "We could not translate your recording",
        body: reason,
      });
      await recordAudit({
        userId: session.user.id,
        organizationId: conversation.organizationId,
        action: AUDIT_ACTIONS.TRANSLATION_FAILED,
        resourceType: "translation_job",
        resourceId: job.id,
        metadata: { code, message: reason },
      });

      return ok({
        ...base,
        status: "failed",
        stage: "failed",
        terminal: true,
        outcome: "failed",
        error: reason,
        errorCode: code,
      });
    }
  } catch (error) {
    return handleRouteError(error);
  }
}

function service(mode: { mode: "iris" | "demo" }) {
  return getTranslationService(mode.mode);
}
