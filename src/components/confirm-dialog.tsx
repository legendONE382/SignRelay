"use client";

import { useEffect, useRef } from "react";
import { AlertTriangle } from "lucide-react";

/**
 * Accessible confirmation dialog for actions that change the state of a
 * conversation. Uses the native <dialog> element so focus trapping, Escape and
 * the backdrop come from the platform rather than hand-rolled logic.
 */
export function ConfirmDialog({
  open,
  title,
  body,
  confirmLabel = "Confirm",
  cancelLabel = "Cancel",
  destructive = false,
  busy = false,
  onConfirm,
  onCancel,
}: {
  open: boolean;
  title: string;
  body: string;
  confirmLabel?: string;
  cancelLabel?: string;
  destructive?: boolean;
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const ref = useRef<HTMLDialogElement | null>(null);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    const onCancelEvent = (event: Event) => {
      event.preventDefault();
      if (!busy) onCancel();
    };
    dialog.addEventListener("cancel", onCancelEvent);
    return () => dialog.removeEventListener("cancel", onCancelEvent);
  }, [busy, onCancel]);

  return (
    <dialog
      ref={ref}
      aria-labelledby="confirm-title"
      aria-describedby="confirm-body"
      className="m-auto w-[min(26rem,calc(100vw-2rem))] rounded-card border border-line bg-white p-0 shadow-[0_28px_70px_-30px_rgba(10,22,40,0.7)] backdrop:bg-navy/45"
    >
      <div className="p-5">
        <div className="flex items-start gap-3">
          <span
            className={`grid h-9 w-9 shrink-0 place-items-center rounded-[9px] ${
              destructive ? "bg-red-soft text-red" : "bg-amber-soft text-amber"
            }`}
          >
            <AlertTriangle size={17} aria-hidden="true" />
          </span>
          <div>
            <h2 id="confirm-title" className="text-[16.5px] font-semibold text-ink">
              {title}
            </h2>
            <p id="confirm-body" className="mt-1.5 text-[14.5px] leading-relaxed text-muted">
              {body}
            </p>
          </div>
        </div>

        <div className="mt-5 flex justify-end gap-2.5">
          <button type="button" className="btn btn-secondary" onClick={onCancel} disabled={busy}>
            {cancelLabel}
          </button>
          <button
            type="button"
            className={destructive ? "btn btn-danger" : "btn btn-primary"}
            onClick={onConfirm}
            disabled={busy}
            autoFocus
          >
            {busy ? "Working…" : confirmLabel}
          </button>
        </div>
      </div>
    </dialog>
  );
}
