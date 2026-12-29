import { ok } from "@/lib/http";
import { getModeInfo } from "@/lib/translate";
import { storageBackend } from "@/lib/storage";

export const dynamic = "force-dynamic";

/** Public, non-secret runtime configuration used for the honest mode banner. */
export async function GET() {
  const info = getModeInfo();
  return ok({
    mode: info.mode,
    model: info.model,
    label: info.label,
    reason: info.reason,
    apiKeyPresent: info.apiKeyPresent,
    misconfigured: info.misconfigured,
    storage: storageBackend(),
    demoMode: info.mode === "demo",
    email: {
      configured: Boolean(process.env.EMAIL_PROVIDER && process.env.EMAIL_FROM),
      provider: process.env.EMAIL_PROVIDER ?? null,
    },
  });
}
