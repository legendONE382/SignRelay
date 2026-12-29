import { formatStamp } from "@/lib/labels";
import type { Message } from "@/db/schema";
import { Notice, StatusPill } from "@/components/brand";
import { ReceiptDetails } from "@/components/receipt-details";

export type ThreadViewer = "customer" | "agent";

/**
 * Conversation timeline. Signed recordings render on a dark "stage" panel; the
 * approved English text always renders on paper, because that is what the
 * business actually receives.
 *
 * For the agent viewer only messages with status `sent` are ever passed in —
 * drafts, unapproved translations and failed jobs are never shown to a business.
 */
export function Thread({
  messages,
  viewer = "customer",
  customerName = "Customer",
  canViewVideo = false,
}: {
  messages: Message[];
  viewer?: ThreadViewer;
  customerName?: string;
  canViewVideo?: boolean;
}) {
  if (messages.length === 0) {
    return (
      <div className="card px-5 py-8 text-center">
        <p className="text-[15.5px] font-semibold text-ink">No messages yet</p>
        <p className="mx-auto mt-1.5 max-w-[46ch] text-[14.5px] leading-relaxed text-muted">
          {viewer === "agent"
            ? "This request has no approved customer messages yet."
            : "Record your first ASL message or type a reply using the composer below."}
        </p>
      </div>
    );
  }

  return (
    <ol className="space-y-5">
      {messages.map((message) => {
        const isAgent = message.senderRole === "agent";
        const showAsCustomer = viewer === "customer" ? !isAgent : !isAgent;
        const pending = message.status === "processing" || message.status === "awaiting_review";
        const text = message.approvedText ?? message.messageText ?? "";
        const videoAllowed =
          message.messageType === "signed_video" &&
          (viewer === "customer" || canViewVideo);

        return (
          <li key={message.id} className={isAgent ? "sm:pr-6" : "sm:pl-6"}>
            <article
              className={
                isAgent
                  ? "card overflow-hidden"
                  : "overflow-hidden rounded-card border border-line bg-paper-2"
              }
            >
              <header className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 border-b border-line px-4 py-2.5">
                <div className="flex flex-wrap items-center gap-2.5">
                  <span
                    className={`grid h-7 w-7 place-items-center rounded-full text-[11px] font-semibold ${
                      isAgent ? "bg-navy text-white" : "bg-signal text-white"
                    }`}
                    aria-hidden="true"
                  >
                    {isAgent ? "S" : showAsCustomer ? "C" : "Y"}
                  </span>
                  <span className="text-[14px] font-semibold text-ink">
                    {isAgent
                      ? viewer === "agent"
                        ? "You (support)"
                        : "Customer support"
                      : viewer === "agent"
                        ? customerName
                        : "You"}
                  </span>
                  <span className="pill pill-muted">
                    {message.messageType === "signed_video" ? "ASL video" : "Typed"}
                  </span>
                  {pending && viewer === "customer" ? (
                    <StatusPill
                      status={message.status}
                      label={
                        message.status === "awaiting_review"
                          ? "Awaiting your approval"
                          : "Translating"
                      }
                    />
                  ) : null}
                </div>
                <time
                  dateTime={message.createdAt.toISOString()}
                  className="mono text-[11.5px] text-muted"
                  title={message.createdAt.toISOString()}
                >
                  {formatStamp(message.createdAt)}
                </time>
              </header>

              <div className="px-4 py-4">
                {message.messageType === "signed_video" ? (
                  <div className="grain rounded-[10px] bg-stage p-3">
                    <div className="flex items-center justify-between gap-3">
                      <span className="eyebrow text-white/55">Original recording</span>
                      <span className="mono text-[11px] text-white/55">
                        {message.videoDurationLabel ?? "—"}
                      </span>
                    </div>
                    {videoAllowed ? (
                      <video
                        className="mt-2.5 w-full rounded-[8px] border border-white/15 bg-black"
                        controls
                        preload="metadata"
                        src={`/api/videos/${message.id}`}
                      />
                    ) : (
                      <p className="mt-2.5 rounded-[8px] border border-white/15 bg-white/5 px-3 py-2.5 text-[13.5px] leading-relaxed text-white/70">
                        {pending
                          ? "Your recording is being processed. It appears here once you approve the translation."
                          : viewer === "agent"
                            ? "The customer has not shared the original recording. Your approved English text is below."
                            : "This recording was discarded."}
                      </p>
                    )}
                    {viewer === "customer" ? (
                      <p
                        className={`mono mt-2.5 text-[11px] ${
                          message.sharedVideo ? "text-teal-soft" : "text-white/50"
                        }`}
                      >
                        {message.sharedVideo
                          ? "Shared with the support agent"
                          : "Not shared with the support agent"}
                      </p>
                    ) : null}
                  </div>
                ) : null}

                {text ? (
                  <div className={message.messageType === "signed_video" ? "mt-4" : ""}>
                    {message.messageType === "signed_video" ? (
                      <p className="eyebrow text-signal">Customer-approved message</p>
                    ) : null}
                    <p className="mt-2 whitespace-pre-wrap text-[15.5px] leading-relaxed text-ink">
                      {text}
                    </p>
                  </div>
                ) : null}

                {!text && message.status === "failed" && viewer === "customer" ? (
                  <div className="mt-1">
                    <Notice tone="red" title="Translation failed">
                      Your recording was not translated. Use the composer below to retry or type
                      your message.
                    </Notice>
                  </div>
                ) : null}

                {message.status === "sent" &&
                message.messageType === "signed_video" &&
                viewer === "customer" ? (
                  <ReceiptDetails message={message} />
                ) : null}

                {message.status === "sent" &&
                message.messageType === "signed_video" &&
                viewer === "agent" ? (
                  <p className="mono mt-3 text-[11.5px] text-muted">
                    Customer-approved message · reviewed before delivery
                    {message.approvalTimestamp
                      ? ` · approved ${formatStamp(message.approvalTimestamp)}`
                      : ""}
                  </p>
                ) : null}
              </div>
            </article>
          </li>
        );
      })}
    </ol>
  );
}
