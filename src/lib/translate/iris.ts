import {
  TranslateError,
  type AdvanceResult,
  type JobState,
  type TranslationService,
  type VideoInput,
  type TranslateStage,
} from "./types";

/**
 * Live Sign-Speak IRIS 5 integration (`/v1`), implemented against the current
 * published documentation at https://docs.sign-speak.com/:
 *
 *   POST /v1/files                    multipart, `purpose` BEFORE `file`
 *   GET  /v1/files/{file_id}          wait for `ready`, handle `rejected`
 *   POST /v1/sign/translations        iris.5.glance + Idempotency-Key → 202
 *   GET  /v1/sign/translations/{id}   poll until completed | failed | canceled
 *
 * Error handling follows the documented error table: branch on `code`, retry
 * 429/500/503 honouring `Retry-After`, never retry other 4xx, and keep the
 * provider's `request_id` so a support ticket can be quoted.
 *
 * The secret key is read from the environment on the server only and is never
 * referenced by any client bundle.
 */

/** Read at call time so configuration changes are picked up without a rebuild. */
function apiKey(): string | undefined {
  return process.env.SIGN_SPEAK_API_KEY;
}

const API_BASE = (process.env.SIGN_SPEAK_API_BASE_URL ?? "https://api.sign-speak.com/v1").replace(
  /\/+$/,
  "",
);
export const IRIS_MODEL = process.env.SIGN_SPEAK_MODEL ?? "iris.5.glance";

export function irisConfigured(): boolean {
  const key = apiKey();
  return Boolean(key && key.startsWith("s8k_"));
}

type ProviderError = { code?: string; message?: string; param?: string; request_id?: string };

async function parseError(res: Response): Promise<{ message: string; code: string; retryAfter?: number }> {
  const retryAfterHeader = res.headers.get("retry-after");
  const requestId = res.headers.get("request-id");
  const raw = await res.text();
  let code = `http_${res.status}`;
  let message = raw.slice(0, 300);

  try {
    const parsed = JSON.parse(raw) as ProviderError & { error?: ProviderError | string };
    const err = typeof parsed.error === "object" && parsed.error ? parsed.error : parsed;
    if (typeof err === "object" && err) {
      code = err.code ?? code;
      message = err.message ?? message;
      if (err.param) message = `${message} (field: ${err.param})`;
    } else if (typeof parsed.error === "string") {
      message = parsed.error;
    }
  } catch {
    /* keep the raw body */
  }

  if (requestId) message = `${message} [request_id: ${requestId}]`;

  const retryAfter = retryAfterHeader ? Number(retryAfterHeader) : undefined;
  return { message, code, retryAfter: Number.isFinite(retryAfter) ? retryAfter : undefined };
}

/** Retry policy straight out of the provider's "Retrying" guidance. */
function isRetryableStatus(status: number): boolean {
  return status === 429 || status === 500 || status === 503;
}

async function call(pathname: string, init: RequestInit, timeoutMs = 60_000): Promise<Response> {
  if (!irisConfigured()) {
    throw new TranslateError(
      "SIGN_SPEAK_API_KEY is missing or is not a Sign-Speak secret key (s8k_sk_…).",
      { retryable: false, code: "provider_not_configured" },
    );
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(`${API_BASE}${pathname}`, {
      ...init,
      signal: controller.signal,
      cache: "no-store",
      headers: { Authorization: `Bearer ${apiKey()}`, ...(init.headers ?? {}) },
    });
  } catch (cause) {
    const aborted = cause instanceof Error && cause.name === "AbortError";
    throw new TranslateError(
      aborted
        ? "The Sign-Speak API did not respond in time."
        : "Could not reach the Sign-Speak API. Check the server's network connection.",
      { retryable: true, code: aborted ? "timeout" : "network_error" },
    );
  } finally {
    clearTimeout(timer);
  }
}

async function expectOk(res: Response, what: string): Promise<void> {
  if (res.ok) return;
  const { message, code, retryAfter } = await parseError(res);
  throw new TranslateError(`${what}: ${message}`, {
    retryable: isRetryableStatus(res.status),
    code,
    status: res.status,
    retryAfterSeconds: retryAfter,
  });
}

function withStage(state: JobState, status: JobState["status"], stage: TranslateStage): JobState {
  return { ...state, status, stage, stageEnteredAt: Date.now() };
}

export const irisService: TranslationService = {
  mode: "iris",
  model: IRIS_MODEL,
  label: `IRIS 5 · ${IRIS_MODEL}`,

  async advance(state: JobState, input: VideoInput): Promise<AdvanceResult> {
    switch (state.stage) {
      /* Phase marker — no network. Marks the job as entering the upload phase. */
      case "preparing":
        return {
          state: withStage(state, "uploading", "uploading"),
          note: "Starting a secure upload to Sign-Speak…",
        };

      case "uploading": {
        const form = new FormData();
        // The API refuses a file part that arrives before `purpose`.
        form.set("purpose", "input");
        form.set(
          "file",
          new Blob([new Uint8Array(input.bytes)], { type: input.mimeType }),
          input.filename,
        );

        const res = await call("/files", { method: "POST", body: form }, 180_000);
        await expectOk(res, "Video upload to Sign-Speak failed");

        const body = (await res.json()) as Record<string, unknown>;
        const fileId = (body.id ?? body.file_id) as string | undefined;
        if (!fileId) {
          throw new TranslateError("Sign-Speak accepted the upload but returned no file id.", {
            retryable: true,
            code: "missing_file_id",
          });
        }

        const status = String(body.status ?? "processing");
        if (status === "rejected") {
          const reason =
            (typeof body.error === "string" && body.error) ||
            "Sign-Speak could not process this video file.";
          throw new TranslateError(`Upload rejected — ${reason}`, {
            retryable: false,
            code: "unsupported_media",
          });
        }

        // `ready` straight away is possible for small files; otherwise the
        // provider validates asynchronously and we poll on the next call.
        if (status === "ready") {
          return {
            state: { ...withStage(state, "uploaded", "submitting"), fileId },
            note: "Media accepted. Ready to start recognition.",
          };
        }

        return {
          state: { ...withStage(state, "uploading", "checking_media"), fileId },
          note: "Upload complete. Sign-Speak is checking the media…",
        };
      }

      case "checking_media": {
        if (!state.fileId) {
          throw new TranslateError("Missing file id for this translation.", {
            retryable: false,
            code: "missing_file_id",
          });
        }
        const res = await call(`/files/${encodeURIComponent(state.fileId)}`, { method: "GET" });
        await expectOk(res, "Could not read the uploaded file status");

        const body = (await res.json()) as Record<string, unknown>;
        const status = String(body.status ?? "processing");

        if (status === "ready") {
          return {
            state: withStage(state, "uploaded", "submitting"),
            note: "Media accepted. Starting recognition.",
          };
        }
        if (status === "rejected") {
          const reason =
            (typeof body.error === "string" && body.error) ||
            "Sign-Speak could not process this video file.";
          throw new TranslateError(`Upload rejected — ${reason}`, {
            retryable: false,
            code: "unsupported_media",
          });
        }
        return { state, note: "Sign-Speak is still inspecting the uploaded video…" };
      }

      case "submitting": {
        if (!state.fileId) {
          throw new TranslateError("Missing file id for this translation.", {
            retryable: false,
            code: "missing_file_id",
          });
        }
        const res = await call("/sign/translations", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            // Reusing the stored key makes repeated clicks safe.
            "Idempotency-Key": state.idempotencyKey,
          },
          body: JSON.stringify({
            model: IRIS_MODEL,
            input: { file_id: state.fileId },
            response_format: "srt",
          }),
        });
        await expectOk(res, "Could not start the translation job");

        const location = res.headers.get("location");
        const body = (await res.json().catch(() => null)) as Record<string, unknown> | null;
        const translationId =
          (body && (body.id ?? body.translation_id)
            ? String(body.id ?? body.translation_id)
            : null) ??
          (location ? (location.split("/").filter(Boolean).pop() ?? null) : null);

        if (!translationId) {
          throw new TranslateError("Sign-Speak accepted the job but returned no translation id.", {
            retryable: true,
            code: "missing_translation_id",
          });
        }

        return {
          state: { ...withStage(state, "processing", "recognising"), translationId },
          note: "Job accepted by IRIS 5. Recognising your signs…",
        };
      }

      case "recognising": {
        if (!state.translationId) {
          throw new TranslateError("Missing translation id for this job.", {
            retryable: false,
            code: "missing_translation_id",
          });
        }
        const res = await call(
          `/sign/translations/${encodeURIComponent(state.translationId)}`,
          { method: "GET" },
        );
        await expectOk(res, "Could not read the translation job");

        const body = (await res.json()) as Record<string, unknown>;
        const status = String(body.status ?? "queued");

        if (status === "completed") {
          let text = typeof body.text === "string" ? body.text.trim() : "";
          const segments = Array.isArray(body.segments)
            ? (body.segments as Array<Record<string, unknown>>)
                .map((s) => ({
                  start: Number(s.start ?? 0),
                  end: Number(s.end ?? 0),
                  text: String(s.text ?? ""),
                }))
                .filter((s) => s.text.length > 0)
            : [];

          // Fall back to joining segment text if the top-level text is empty.
          if (!text && segments.length > 0) {
            text = segments.map((s) => s.text).join(" ").trim();
          }

          // Last resort: if a caption_file URL is present, fetch and parse it.
          if (!text) {
            const captionFile = body.caption_file as { url?: string } | null;
            if (captionFile?.url) {
              try {
                const capRes = await fetch(captionFile.url, { cache: "no-store" });
                if (capRes.ok) {
                  const capText = await capRes.text();
                  // Strip SRT/VTT timing lines, keep cue text.
                  const lines = capText
                    .split(/\r?\n/)
                    .map((l) => l.trim())
                    .filter((l) => l && !/^\d+$/.test(l) && !/-->/ .test(l) && !/^(WEBVTT|X-TIMESTAMP)/i.test(l));
                  text = lines.join(" ").replace(/\s+/g, " ").trim();
                }
              } catch {
                /* ignore — fall through to empty_result */
              }
            }
          }

          if (!text) {
            throw new TranslateError(
              "IRIS 5 finished but returned no text. This usually means the video had no visible signing, or the recording was too short.",
              { retryable: false, code: "empty_result" },
            );
          }
          return { state: withStage(state, "completed", "completed"), text, segments };
        }

        if (status === "failed" || status === "canceled") {
          const err = (body.error ?? null) as { code?: string; message?: string } | null;
          throw new TranslateError(
            err?.message ??
              (status === "canceled" ? "The job was canceled." : "IRIS 5 could not process this video."),
            { retryable: false, code: err?.code ?? (status === "canceled" ? "canceled" : "processing_failed") },
          );
        }

        return {
          state,
          note:
            status === "in_progress"
              ? "IRIS 5 is recognising your signs. This can take up to a minute."
              : "Waiting for an IRIS 5 worker to pick up your job…",
        };
      }

      default:
        return { state };
    }
  },
};
