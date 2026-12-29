import Link from "next/link";
import { ArrowRight, Inbox, Plus } from "lucide-react";
import { getSession } from "@/lib/auth";
import { listCustomerConversations, unreadNotificationCount } from "@/lib/data";
import { formatRelativeTime, ISSUE_LABELS, STATUS_LABELS, type IssueCategory } from "@/lib/labels";
import { Notice, StatusPill } from "@/components/brand";
import { and, eq, inArray } from "drizzle-orm";
import { db } from "@/db";
import { conversations, messages } from "@/db/schema";

export const dynamic = "force-dynamic";

/** Agent replies the customer has not opened yet. */
async function unreadReplyCounts(conversationIds: string[]): Promise<Record<string, number>> {
  if (conversationIds.length === 0) return {};

  const [threads, owners] = await Promise.all([
    db
      .select()
      .from(messages)
      .where(
        and(
          inArray(messages.conversationId, conversationIds),
          eq(messages.senderRole, "agent"),
          eq(messages.status, "sent"),
        ),
      )
      .orderBy(messages.createdAt),
    db
      .select({ id: conversations.id, customerReadAt: conversations.customerReadAt })
      .from(conversations)
      .where(inArray(conversations.id, conversationIds)),
  ]);

  const readAt = new Map(owners.map((c) => [c.id, c.customerReadAt]));
  const counts: Record<string, number> = {};
  for (const message of threads) {
    const seen = readAt.get(message.conversationId) ?? new Date(0);
    if (message.createdAt > seen) {
      counts[message.conversationId] = (counts[message.conversationId] ?? 0) + 1;
    }
  }
  return counts;
}

export default async function CustomerDashboardPage() {
  const session = await getSession();
  if (!session) return null;

  const conversations = await listCustomerConversations(session.user.id);
  const unread = await unreadNotificationCount(session.user.id);
  const unreadReplies = await unreadReplyCounts(conversations.map((c) => c.id));

  const firstName = session.user.name.split(" ")[0];

  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="eyebrow text-signal">Signed in as {session.user.role}</p>
          <h1 className="display mt-3 text-[clamp(2rem,5vw,2.9rem)] text-ink">
            {conversations.length > 0 ? `Welcome back, ${firstName}.` : `Welcome, ${firstName}.`}
          </h1>
          <p className="mt-2 max-w-[56ch] text-[15.5px] leading-relaxed text-muted">
             Record a message in ASL, review the English translation, approve it, then send it
             through your own Email or WhatsApp. Every message stays in your history.
          </p>
        </div>
        <Link href="/customer/new" className="btn btn-primary">
          <Plus size={17} aria-hidden="true" /> New request
        </Link>
      </div>

      {unread > 0 ? (
        <div className="mt-6">
          <Notice tone="signal" title={`${unread} unread notification${unread === 1 ? "" : "s"}`}>
            Open the bell in the header to see replies and translation updates.
          </Notice>
        </div>
      ) : null}

      {conversations.length === 0 ? (
        <div className="card mt-8 px-6 py-10 text-center">
          <span className="mx-auto grid h-12 w-12 place-items-center rounded-full bg-paper-2 text-navy">
            <Inbox size={22} aria-hidden="true" />
          </span>
          <h2 className="mt-4 text-[19px] font-semibold text-ink">No requests yet</h2>
          <p className="mx-auto mt-2 max-w-[46ch] text-[15px] leading-relaxed text-muted">
            Start with what went wrong. You will record your message in ASL next, then review the
            English translation yourself before it is sent.
          </p>
          <Link href="/customer/new" className="btn btn-primary mt-6">
            Start your first request
          </Link>
        </div>
      ) : (
        <section className="mt-8" aria-label="Recent requests">
          <div className="flex items-end justify-between gap-3 border-b border-line pb-3">
            <h2 className="eyebrow text-muted">Recent requests</h2>
            <span className="mono text-[11.5px] text-muted">{conversations.length} total</span>
          </div>

          <ul className="mt-4 space-y-3.5">
            {conversations.map((conversation) => {
              const replies = unreadReplies[conversation.id] ?? 0;
              return (
                <li key={conversation.id}>
                  <Link
                    href={`/customer/conversations/${conversation.id}`}
                    className="card group block px-5 py-4 transition-colors hover:border-navy"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2.5">
                          <h3 className="text-[16.5px] font-semibold leading-snug text-ink">
                            {conversation.subject}
                          </h3>
                          <span className="pill pill-muted">
                            {ISSUE_LABELS[conversation.issueCategory as IssueCategory] ??
                              conversation.issueCategory}
                          </span>
                          {replies > 0 ? (
                            <span className="pill pill-signal">
                              {replies} new repl{replies === 1 ? "y" : "ies"}
                            </span>
                          ) : null}
                        </div>
                        <p className="mt-1.5 text-[13.5px] text-muted">
                          {conversation.orderReference ? `Order ${conversation.orderReference} · ` : ""}
                          Last activity {formatRelativeTime(conversation.lastActivityAt)}
                        </p>
                      </div>
                      <div className="flex shrink-0 items-center gap-3">
                        <StatusPill
                          status={conversation.status}
                          label={
                            STATUS_LABELS[conversation.status as keyof typeof STATUS_LABELS] ??
                            conversation.status
                          }
                        />
                        <ArrowRight
                          size={17}
                          className="text-muted transition-transform group-hover:translate-x-0.5 group-hover:text-signal"
                          aria-hidden="true"
                        />
                      </div>
                    </div>
                  </Link>
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </div>
  );
}
