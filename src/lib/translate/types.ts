import type { JobStatus } from "@/db/schema";

export type { JobStatus };

/** UI step within a status — persisted so progress survives a page reload. */
export type TranslateStage =
  | "preparing"
  | "uploading"
  | "checking_media"
  | "submitting"
  | "recognising"
  | "completed"
  | "failed";

export const STAGE_ORDER: TranslateStage[] = [
  "preparing",
  "uploading",
  "checking_media",
  "submitting",
  "recognising",
  "completed",
];

export type Segment = { start: number; end: number; text: string };

export type JobState = {
  status: JobStatus;
  stage: TranslateStage;
  /** Epoch ms at which the current stage began — drives dwell-based progress. */
  stageEnteredAt: number;
  fileId: string | null;
  translationId: string | null;
  idempotencyKey: string;
  attempts: number;
  errorCode: string | null;
  errorMessage: string | null;
};

export type VideoInput = {
  bytes: Buffer;
  mimeType: string;
  filename: string;
  /** Issue category — used only by demo mode to pick a coherent sample transcript. */
  hint?: string;
};

export type AdvanceResult = {
  state: JobState;
  text?: string;
  segments?: Segment[];
  /** Non-fatal note shown while the job keeps running. */
  note?: string;
  warning?: string;
};

export interface TranslationService {
  mode: "iris" | "demo";
  model: string;
  /** Human-readable name shown in the UI so the mode is never ambiguous. */
  label: string;
  advance(state: JobState, input: VideoInput): Promise<AdvanceResult>;
}

export function initialState(idempotencyKey: string): JobState {
  return {
    status: "queued",
    stage: "preparing",
    stageEnteredAt: Date.now(),
    fileId: null,
    translationId: null,
    idempotencyKey,
    attempts: 0,
    errorCode: null,
    errorMessage: null,
  };
}

/**
 * Provider error.
 *
 * `retryable` decides whether the job stays alive (network blips, 429, 5xx)
 * or fails permanently (4xx, unsupported media) — matching Sign-Speak's own
 * guidance: retry 429/500/503 with backoff, never retry other 4xx unchanged.
 */
export class TranslateError extends Error {
  readonly retryable: boolean;
  readonly code: string;
  readonly status?: number;
  readonly retryAfterSeconds?: number;

  constructor(
    message: string,
    options: { retryable?: boolean; code?: string; status?: number; retryAfterSeconds?: number } = {},
  ) {
    super(message);
    this.name = "TranslateError";
    this.retryable = options.retryable ?? false;
    this.code = options.code ?? "error";
    this.status = options.status;
    this.retryAfterSeconds = options.retryAfterSeconds;
  }
}
