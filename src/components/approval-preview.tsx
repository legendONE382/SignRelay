"use client";

import { useState } from "react";
import { Check, PencilLine, RotateCcw, ShieldCheck } from "lucide-react";

const DRAFT =
  "i order the black shoe but the box have the brown shoe inside i want the black one send again";
const APPROVED =
  "I ordered the black shoe, but the box contained a brown one. Please send the correct black shoe as a replacement.";

/**
 * The landing page's interactive preview. It reproduces the real review step:
 * the visitor edits an AI draft and must approve it before anything is "sent".
 */
export function ApprovalPreview() {
  const [text, setText] = useState(DRAFT);
  const [approved, setApproved] = useState(false);
  const [edited, setEdited] = useState(false);

  const changed = text.trim() !== DRAFT.trim();

  function reset() {
    setApproved(false);
    setText(DRAFT);
    setEdited(false);
  }

  return (
    <div className="overflow-hidden rounded-card border border-line bg-white shadow-[0_1px_2px_rgba(10,22,40,0.05)]">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line bg-paper-2 px-4 py-3 sm:px-5">
        <div className="flex items-center gap-2">
          <span className="pill pill-teal">
            <span className="pill-dot" aria-hidden="true" />
            Demo mode · sample transcript
          </span>
        </div>
        <span className="mono text-[11px] text-muted">msg_preview_01 · iris.5.glance</span>
      </div>

      <div className="grid gap-0 md:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
        {/* Dark stage: the recording */}
        <div className="grain relative bg-stage px-4 py-5 sm:px-5">
          <p className="eyebrow text-white/55">Original recording</p>
          <div className="mt-3 flex aspect-video items-center justify-center rounded-[10px] border border-white/15 bg-[url('/images/stage-dark.jpg')] bg-cover bg-center">
            <div className="text-center">
              <div className="mx-auto grid h-12 w-12 place-items-center rounded-full border border-white/30 bg-white/10">
                <span className="ml-1 block h-0 w-0 border-y-[8px] border-l-[13px] border-y-transparent border-l-white" />
              </div>
              <p className="mono mt-3 text-[11px] text-white/60">00:14 · ASL</p>
            </div>
          </div>
          <p className="mt-3 text-[13px] leading-relaxed text-white/70">
            Position your camera so your face and hands remain visible. Record in a well-lit
            environment.
          </p>
        </div>

        {/* Paper: the text the agent will read */}
        <div className="px-4 py-5 sm:px-5">
          {approved ? (
            <div>
              <div className="flex items-center gap-2 text-green">
                <ShieldCheck size={16} aria-hidden="true" />
                <span className="eyebrow">Customer-approved message</span>
              </div>
              <p className="mt-3 rounded-[10px] border border-line bg-paper px-3.5 py-3 text-[15px] leading-relaxed text-ink">
                {text.trim() || APPROVED}
              </p>

              <dl className="mono mt-4 space-y-1.5 border-t border-dashed border-line-strong pt-4 text-[11.5px] text-muted">
                <div className="flex justify-between gap-4">
                  <dt>Message</dt>
                  <dd className="text-ink">msg_preview_01</dd>
                </div>
                <div className="flex justify-between gap-4">
                  <dt>AI draft</dt>
                  <dd className="text-ink">{changed ? "edited by customer" : "unchanged"}</dd>
                </div>
                <div className="flex justify-between gap-4">
                  <dt>Model</dt>
                  <dd className="text-ink">iris.5.glance</dd>
                </div>
                <div className="flex justify-between gap-4">
                  <dt>Original video shared</dt>
                  <dd className="text-ink">no</dd>
                </div>
                <div className="flex justify-between gap-4">
                  <dt>Approved</dt>
                  <dd className="text-ink">just now</dd>
                </div>
              </dl>

              <p className="mt-4 text-[13px] leading-relaxed text-muted">
                Reviewed and approved by the customer before delivery. This receipt documents the
                approval — it is not a certified translation.
              </p>

              <button type="button" className="btn btn-secondary btn-sm mt-4" onClick={reset}>
                <RotateCcw size={15} aria-hidden="true" /> Try the draft again
              </button>
            </div>
          ) : (
            <div>
              <p className="eyebrow text-signal">AI draft · needs your review</p>
              <h3 className="mt-2 text-[17px] font-semibold leading-snug text-ink">
                Does this English message say what you meant?
              </h3>
              <label className="label mt-4" htmlFor="preview-draft">
                Translation from your signed video
              </label>
              <textarea
                id="preview-draft"
                className="textarea"
                rows={5}
                value={text}
                onChange={(e) => {
                  setText(e.target.value);
                  setEdited(true);
                }}
              />
              <p className="hint">
                {edited
                  ? "You have edited the draft. Your version is what the agent will read."
                  : "AI-generated drafts are not always right. Correct anything that is wrong."}
              </p>

              <div className="mt-4 flex flex-wrap gap-2">
                <button type="button" className="btn btn-primary" onClick={() => setApproved(true)}>
                  <Check size={16} aria-hidden="true" /> Approve and send
                </button>
                <button
                  type="button"
                  className="btn btn-ghost"
                  onClick={() => setText(APPROVED)}
                >
                  <PencilLine size={16} aria-hidden="true" /> Apply suggested wording
                </button>
              </div>
              <p className="mt-3 text-[13px] leading-relaxed text-muted">
                Nothing is sent to the business until you approve it.
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
