"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Lock, Share2 } from "lucide-react";

/**
 * Second, separate consent control: whether the original recording is visible
 * to the support agent. Toggling it never retroactively un-shares messages that
 * were already sent with sharing on — the snapshot is shown explicitly.
 */
export function VideoConsent({
  conversationId,
  consent,
}: {
  conversationId: string;
  consent: boolean;
}) {
  const router = useRouter();
  const [value, setValue] = useState(consent);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function toggle(next: boolean) {
    setValue(next);
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/conversations/${conversationId}/video-consent`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ consent: next }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(data.error ?? "Could not update your choice.");
      router.refresh();
    } catch (err) {
      setValue(!next);
      setError(err instanceof Error ? err.message : "Could not update your choice.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="card p-4 sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex gap-3">
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-[9px] bg-paper-2 text-navy">
            {value ? <Share2 size={17} aria-hidden="true" /> : <Lock size={17} aria-hidden="true" />}
          </span>
          <div>
            <h2 className="text-[15.5px] font-semibold text-ink">
              Share the original video with the support agent
            </h2>
            <p className="mt-1 max-w-[62ch] text-[14px] leading-relaxed text-muted">
              {value
                ? "The agent can watch the recordings in this request. Turn this off at any time and they become inaccessible immediately."
                : "The agent receives your approved English text only and cannot open your recordings. This is the default."}
            </p>
          </div>
        </div>

        <button
          type="button"
          role="switch"
          aria-checked={value}
          aria-label="Share the original video with the support agent"
          disabled={busy}
          onClick={() => toggle(!value)}
          className={`relative h-8 w-14 shrink-0 rounded-full border transition-colors disabled:opacity-60 ${
            value ? "border-signal bg-signal" : "border-line-strong bg-paper-2"
          }`}
        >
          <span
            className={`absolute top-0.5 h-6 w-6 rounded-full bg-white shadow transition-all ${
              value ? "left-[calc(100%-1.625rem)]" : "left-0.5"
            }`}
            aria-hidden="true"
          />
          <span className="sr-only">
            {value ? "Video sharing is on" : "Video sharing is off"}
          </span>
        </button>
      </div>

      {error ? (
        <p className="hint mt-3 text-red" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}
