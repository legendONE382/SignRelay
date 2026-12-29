import type { AdvanceResult, JobState, TranslationService, VideoInput, TranslateStage } from "./types";

/**
 * DEMO MODE — explicitly labelled everywhere it is used.
 *
 * Only reachable when SIGNRELAY_DEMO_MODE=true. It never runs as a fallback
 * when a live request fails: if live mode is selected and the key is missing,
 * the API returns a setup error instead of quietly substituting sample text.
 *
 * It walks exactly the same persisted state machine as the live service, so
 * every stage, retry and approval path in the product is exercised for real —
 * the only difference is that the English draft comes from a fixed sample
 * transcript rather than a recognition model.
 */

const MIN_STAGE_MS = 1100;

const FLOW: Array<{ status: JobState["status"]; stage: TranslateStage }> = [
  { status: "uploading", stage: "uploading" },
  { status: "uploading", stage: "checking_media" },
  { status: "uploaded", stage: "submitting" },
  { status: "processing", stage: "recognising" },
  { status: "completed", stage: "completed" },
];

type Sample = { text: string; segments: Array<{ start: number; end: number; text: string }> };

const FALLBACK: Sample = {
  text: "I have a question about my account that I cannot resolve through the help pages. Please have someone from your team reply to me here.",
  segments: [
    { start: 0, end: 5.5, text: "I have a question about my account" },
    { start: 5.5, end: 10.2, text: "that I cannot resolve through the help pages." },
    { start: 10.2, end: 15.8, text: "Please have someone from your team reply to me here." },
  ],
};

const SAMPLES: Record<string, Sample> = {
  wrong_item: {
    text: "I ordered a black shoe but I received a brown one. I would like the correct black shoe sent as a replacement. The order number is on my confirmation email.",
    segments: [
      { start: 0, end: 3.4, text: "I ordered a black shoe" },
      { start: 3.4, end: 6.8, text: "but I received a brown one." },
      { start: 6.8, end: 11.2, text: "I would like the correct black shoe sent as a replacement." },
      { start: 11.2, end: 15, text: "The order number is on my confirmation email." },
    ],
  },
  delivery_problem: {
    text: "My delivery never arrived. The tracking page says it was delivered, but nothing was left at my address. Please check where the driver left it.",
    segments: [
      { start: 0, end: 3.2, text: "My delivery never arrived." },
      { start: 3.2, end: 8.1, text: "The tracking page says it was delivered," },
      { start: 8.1, end: 13.5, text: "but nothing was left at my address." },
      { start: 13.5, end: 17.4, text: "Please check where the driver left it." },
    ],
  },
  damaged_product: {
    text: "The item arrived damaged. The box was crushed and the product is scratched. I would like a replacement or a refund, whichever is quicker.",
    segments: [
      { start: 0, end: 3.1, text: "The item arrived damaged." },
      { start: 3.1, end: 7.6, text: "The box was crushed and the product is scratched." },
      { start: 7.6, end: 13.8, text: "I would like a replacement or a refund, whichever is quicker." },
    ],
  },
  refund_request: {
    text: "I would like a refund for this order. I have already returned the item and the tracking shows it was delivered to your warehouse two days ago.",
    segments: [
      { start: 0, end: 3.6, text: "I would like a refund for this order." },
      { start: 3.6, end: 9.4, text: "I have already returned the item" },
      { start: 9.4, end: 15.2, text: "and the tracking shows it reached your warehouse two days ago." },
    ],
  },
  missing_item: {
    text: "One item from my order is missing. Everything else was in the box. Please send the missing item or refund it to my card.",
    segments: [
      { start: 0, end: 4.2, text: "One item from my order is missing." },
      { start: 4.2, end: 8.4, text: "Everything else was in the box." },
      { start: 8.4, end: 14.1, text: "Please send the missing item or refund it to my card." },
    ],
  },
  other: FALLBACK,
};

const NOTES: Record<TranslateStage, string> = {
  preparing: "Preparing your video",
  uploading: "Uploading securely",
  checking_media: "Checking the media",
  submitting: "Sending to IRIS 5",
  recognising: "Recognising your signs",
  completed: "Preparing your translation",
  failed: "Failed",
};

export const demoService: TranslationService = {
  mode: "demo",
  model: "sample-transcript.demo",
  label: "Demo mode · sample transcript",

  async advance(state: JobState, input: VideoInput): Promise<AdvanceResult> {
    if (state.status === "completed" || state.status === "failed" || state.status === "canceled") {
      return { state };
    }

    const index = FLOW.findIndex((f) => f.stage === state.stage && f.status === state.status);
    const next = FLOW[index < 0 ? 0 : index + 1];
    if (!next) return { state };

    // Hold each stage long enough for the progress list to read honestly.
    const dwell = Date.now() - state.stageEnteredAt;
    if (next.stage !== state.stage && dwell < MIN_STAGE_MS) {
      const remaining = Math.ceil((MIN_STAGE_MS - dwell) / 1000);
      return { state, note: `${NOTES[state.stage]}… (${remaining}s)` };
    }

    const advanced: JobState = {
      ...state,
      status: next.status,
      stage: next.stage,
      stageEnteredAt: Date.now(),
      fileId: state.fileId ?? "file_demo_0001",
      translationId: state.translationId ?? "slrtx_demo_0001",
    };

    if (next.stage === "completed") {
      const sample = SAMPLES[input.hint ?? ""] ?? FALLBACK;
      return {
        state: advanced,
        text: sample.text,
        segments: sample.segments,
        note: "Sample transcript produced in demo mode.",
      };
    }

    return { state: advanced, note: `${NOTES[next.stage]}…` };
  },
};
