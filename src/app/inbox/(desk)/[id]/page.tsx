import { notFound } from "next/navigation";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { conversations, type Message } from "@/db/schema";
import { getSession, isStaffFor } from "@/lib/auth";
import { listAgents, listMessages, updateConversation } from "@/lib/data";
import { InboxDetail } from "@/components/inbox-detail";

export const dynamic = "force-dynamic";

export const metadata = { title: "Conversation · Support inbox" };

export default async function AgentConversationPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const session = await getSession();
  if (!session) notFound();

  const rows = await db.select().from(conversations).where(eq(conversations.id, id)).limit(1);
  const conversation = rows[0];
  if (!conversation) notFound();

  // Tenant isolation: staff only ever reach their own workspace's rows.
  if (!(await isStaffFor(session, conversation.organizationId))) notFound();

  const all = await listMessages(id);
  // Privacy rule: the agent only ever receives approved, sent messages.
  const visible: Message[] = all
    .filter((m) => m.status === "sent")
    // Strip the private storage reference and any draft from the client payload.
    .map((m) => ({ ...m, draftTranslation: null, originalVideoReference: null }));

  const canViewVideo =
    conversation.videoSharingConsent &&
    all.some(
      (m) =>
        m.status === "sent" &&
        m.messageType === "signed_video" &&
        Boolean(m.originalVideoReference),
    );

  const agents = await listAgents(conversation.organizationId);
  await updateConversation(id, { agentReadAt: new Date() });

  return (
    <InboxDetail
      conversation={conversation}
      messages={visible}
      canViewVideo={canViewVideo}
      agents={agents}
      currentAgentId={session.user.id}
      isOwner={session.user.role === "admin"}
    />
  );
}
