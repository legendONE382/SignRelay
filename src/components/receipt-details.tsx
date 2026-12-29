import { formatStamp } from "@/lib/labels";
import type { Message } from "@/db/schema";

/**
 * The SignRelay Translation Receipt — attached to every approved signed message.
 * It documents what was approved; it is explicitly not a certified or
 * cryptographically verified translation.
 */
export function ReceiptDetails({ message }: { message: Message }) {
  const draft = message.draftTranslation ?? "";
  const approved = message.approvedText ?? message.messageText ?? "";
  const edited = draft.trim() !== approved.trim();

  return (
    <details className="mt-4 rounded-[10px] border border-dashed border-line-strong bg-white">
      <summary className="cursor-pointer px-4 py-3 text-[13.5px] font-semibold text-signal">
        Translation Receipt · customer-approved message
      </summary>
      <div className="border-t border-dashed border-line-strong px-4 py-4">
        <p className="text-[13.5px] leading-relaxed text-muted">
          Reviewed and approved by the customer before delivery. This receipt documents the
          approval — it is not a certified translation.
        </p>

        {edited ? (
          <div className="mt-3">
            <p className="eyebrow text-muted">Original AI draft</p>
            <p className="mono mt-1.5 rounded-[8px] bg-paper-2 px-3 py-2.5 text-[12.5px] leading-relaxed text-muted">
              {draft || "—"}
            </p>
          </div>
        ) : null}

        <dl className="mono mt-3.5 space-y-1.5 text-[11.5px] text-muted">
          <Row label="Message" value={message.id} />
          <Row label="Approved text" value={edited ? "edited by customer" : "unchanged"} />
          <Row label="Model" value={message.translationModel ?? "unknown"} />
          <Row label="Mode" value={message.translationMode === "iris" ? "live IRIS 5" : "demo"} />
          <Row
            label="Approval"
            value={message.approvalTimestamp ? formatStamp(message.approvalTimestamp) : "—"}
          />
          <Row label="Original video shared" value={message.sharedVideo ? "yes" : "no"} />
        </dl>
      </div>
    </details>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between gap-4">
      <dt>{label}</dt>
      <dd className="truncate text-ink" title={value}>
        {value}
      </dd>
    </div>
  );
}
