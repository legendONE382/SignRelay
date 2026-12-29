import { demoService } from "./demo";
import { IRIS_MODEL, irisConfigured, irisService } from "./iris";
import type { TranslationService } from "./types";

export * from "./types";

export type ModeChoice = "iris" | "demo";

export type ModeInfo = {
  mode: ModeChoice;
  model: string;
  label: string;
  /** Always surfaced in the UI — never a silent substitution. */
  reason: string;
  apiKeyPresent: boolean;
  /** True when live mode is selected but the credential is missing. */
  misconfigured: boolean;
};

function flag(name: string): boolean {
  return (process.env[name] ?? "").toLowerCase() === "true";
}

/**
 * Resolves the translation mode from explicit configuration only.
 *
 *   SIGNRELAY_DEMO_MODE=true   → sample transcripts, labelled as demo
 *   SIGNRELAY_DEMO_MODE=false  → live IRIS 5; if the key is missing the app
 *                                reports a setup error instead of pretending
 *                                to translate
 *
 * There is deliberately no "fall back to demo when the live call fails" path.
 */
export function getModeInfo(): ModeInfo {
  const apiKeyPresent = irisConfigured();
  const demoRequested = flag("SIGNRELAY_DEMO_MODE");

  if (demoRequested) {
    return {
      mode: "demo",
      model: demoService.model,
      label: demoService.label,
      reason:
        "SIGNRELAY_DEMO_MODE=true — translations are clearly labelled sample transcripts, not IRIS 5 output.",
      apiKeyPresent,
      misconfigured: false,
    };
  }

  if (apiKeyPresent) {
    return {
      mode: "iris",
      model: irisService.model,
      label: irisService.label,
      reason: `Live Sign-Speak IRIS 5 (${IRIS_MODEL}).`,
      apiKeyPresent: true,
      misconfigured: false,
    };
  }

  return {
    mode: "iris",
    model: IRIS_MODEL,
    label: "IRIS 5 · not configured",
    reason:
      "Live mode is selected but SIGN_SPEAK_API_KEY is missing or invalid (expected an s8k_sk_… secret key). Translation requests will return a setup error until it is added.",
    apiKeyPresent: false,
    misconfigured: true,
  };
}

export function getTranslationService(mode: ModeChoice = getModeInfo().mode): TranslationService {
  return mode === "demo" ? demoService : irisService;
}
