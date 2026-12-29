import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, KeyRound } from "lucide-react";
import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { conversations, messages, translationJobs } from "@/db/schema";
import { getSession } from "@/lib/auth";
import { listMessages } from "@/lib/data";
import { formatStamp, ISSUE_LABELS, STATUS_LABELS, type IssueCategory } from "@/lib/labels";
import { Notice, StatusPill } from "@/components/brand";
import { Thread } from "@/components/thread";
import { Composer } from "@/components/composer";
import { VideoConsent } from "@/components/video-consent";
import { getModeInfo } from "@/lib/translate";

export const dynamic = "force-dynamic";

export const metadata = { title: "Conversation" };

export default async function ConversationPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const session = await getSession();
  if (!session) notFound();

  const rows = await db
    .select()
    .from(conversations)
    .where(and(eq(conversations.id, id), eq(conversations.customerId, session.user.id)))
    .limit(1);
  const conversation = rows[0];
  if (!conversation) notFound();

  const thread = await listMessages(id);

  // The one message still in flight, if any — lets the review/resume state
  // survive a page reload.
  const inFlightRow = [...thread]
    .reverse()
    .find(
      (m) =>
        m.senderRole === "customer" &&
        (m.status === "processing" || m.status === "awaiting_review" || m.status === "failed"),
    );

  let inFlight: React.ComponentProps<typeof Composer>["inFlight"] = null;
  if (inFlightRow) {
    const jobRows = inFlightRow.translationJobId
      ? await db
          .select()
          .from(translationJobs)
          .where(eq(translationJobs.id, inFlightRow.translationJobId))
          .limit(1)
      : [];
    inFlight = {
      id: inFlightRow.id,
      status: inFlightRow.status,
      messageType: inFlightRow.messageType,
      draftTranslation: inFlightRow.draftTranslation,
      approvedText: inFlightRow.approvedText,
      jobId: inFlightRow.translationJobId,
      translationStatus: inFlightRow.translationStatus,
      videoUrl: inFlightRow.originalVideoReference ? `/api/videos/${inFlightRow.id}` : null,
      durationLabel: inFlightRow.videoDurationLabel,
      translationMode: inFlightRow.translationMode,
      translationModel: inFlightRow.translationModel,
      error: jobRows[0]?.errorMessage ?? null,
    };
  }

  // Opening the thread marks agent replies as seen.
  await db
    .update(conversations)
    .set({ customerReadAt: new Date() })
    .where(eq(conversations.id, id));

  const mode = getModeInfo();
  const sentCount = thread.filter((m) => m.status === "sent").length;

  return (
    <div>
      <Link
        href="/customer"
        className="link-plain inline-flex items-center gap-1.5 text-sm font-medium text-muted hover:text-signal"
      >
        <ArrowLeft size={16} aria-hidden="true" /> All requests
      </Link>

      <header className="mt-4 border-b border-line pb-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="display text-[clamp(1.75rem,4.5vw,2.6rem)] text-ink">
                {conversation.subject}
              </h1>
              <StatusPill
                status={conversation.status}
                label={
                  STATUS_LABELS[conversation.status as keyof typeof STATUS_LABELS] ??
                  conversation.status
                }
              />
            </div>
            <p className="mt-2 flex flex-wrap items-center gap-2 text-[14.5px] text-muted">
              <span className="pill pill-muted">
                {ISSUE_LABELS[conversation.issueCategory as IssueCategory] ??
                  conversation.issueCategory}
              </span>
              {conversation.orderReference ? <span>Order {conversation.orderReference}</span> : null}
              <span>Opened {formatStamp(conversation.createdAt)}</span>
            </p>
            {conversation.description ? (
              <p className="mt-3 max-w-[68ch] text-[15px] leading-relaxed text-ink">
                {conversation.description}
              </p>
            ) : null}
          </div>

          <div className="card-flat shrink-0 px-4 py-3">
            <div className="flex items-center gap-2 text-muted">
              <KeyRound size={14} aria-hidden="true" />
              <span className="eyebrow">Request ref</span>
            </div>
            <p className="mono mt-1.5 text-[15px] font-semibold tracking-wide text-signal-dark">
              {conversation.id.replace(/^conv_/, "").slice(0, 10).toUpperCase()}
            </p>
            <p className="mt-1 max-w-[15rem] text-[12px] leading-snug text-muted">
              Quote this if you contact support another way.
            </p>
          </div>
        </div>
      </header>

      <div className="mt-5">
        <VideoConsent conversationId={conversation.id} consent={conversation.videoSharingConsent} />
      </div>

      {mode.misconfigured ? (
        <div className="mt-5">
          <Notice tone="red" title="Live translation is not configured">
            {mode.reason}
          </Notice>
        </div>
      ) : mode.mode === "demo" ? (
        <div className="mt-5">
          <Notice tone="amber" title="Demo mode is active">
            {mode.reason} The workflow below is real; the English draft is a sample transcript.
          </Notice>
        </div>
      ) : null}

      <section className="mt-7" aria-label="Conversation history">
        <div className="mb-3 flex items-center justify-between gap-3">
          <h2 className="eyebrow text-muted">Conversation</h2>
          <span className="mono text-[11.5px] text-muted">{sentCount} sent</span>
        </div>
        <Thread messages={thread} />
      </section>

      <div className="mt-7">
        <Composer
          conversationId={conversation.id}
          issueCategory={conversation.issueCategory}
          videoSharingConsent={conversation.videoSharingConsent}
          inFlight={inFlight}
          mode={mode.mode}
          modeLabel={mode.label}
          modeReason={mode.reason}
          preferredContact={conversation.preferredContact}
        />
      </div>
    </div>
  );
}
