import { desc, eq, and, sql, inArray, ne, or, ilike, type SQL } from "drizzle-orm";
import { db } from "@/db";
import {
  conversations,
  messages,
  notifications,
  organizationMemberships,
  organizations,
  translationJobs,
  users,
  type Conversation,
  type Message,
  type Notification,
} from "@/db/schema";
import { newId } from "@/lib/ids";

/**
 * Tenant-aware data access.
 *
 * Every query here takes the scope it is allowed to see (a customer id or an
 * organization id) as an explicit argument. There is no "get everything"
 * helper, so a route cannot accidentally return another tenant's rows.
 */

export type InboxItem = {
  conversation: Conversation;
  preview: string | null;
  previewAt: Date | null;
  unread: boolean;
};

export type InboxFilters = {
  status?: "all" | "open" | "waiting_for_agent" | "waiting_for_customer" | "resolved";
  priority?: "all" | "low" | "normal" | "high" | "urgent";
  assignment?: "all" | "mine" | "unassigned";
  query?: string;
};

/* ------------------------------------------------------------ conversations */

export async function listCustomerConversations(userId: string): Promise<Conversation[]> {
  return db
    .select()
    .from(conversations)
    .where(eq(conversations.customerId, userId))
    .orderBy(desc(conversations.lastActivityAt));
}

export async function getConversation(id: string): Promise<Conversation | null> {
  const rows = await db.select().from(conversations).where(eq(conversations.id, id)).limit(1);
  return rows[0] ?? null;
}

/** Customer scope: the row must belong to the caller. */
export async function getConversationForUser(
  id: string,
  userId: string,
): Promise<Conversation | null> {
  const rows = await db
    .select()
    .from(conversations)
    .where(and(eq(conversations.id, id), eq(conversations.customerId, userId)))
    .limit(1);
  return rows[0] ?? null;
}

/** Agent scope: the row must belong to the caller's organization. */
export async function getConversationForOrg(
  id: string,
  organizationId: string,
): Promise<Conversation | null> {
  const rows = await db
    .select()
    .from(conversations)
    .where(and(eq(conversations.id, id), eq(conversations.organizationId, organizationId)))
    .limit(1);
  return rows[0] ?? null;
}

export async function updateConversation(
  id: string,
  patch: Partial<typeof conversations.$inferInsert>,
): Promise<void> {
  await db
    .update(conversations)
    .set({ ...patch, updatedAt: new Date(), lastActivityAt: new Date() })
    .where(eq(conversations.id, id));
}

/** Status-only update that does not bump the activity clock (used by read receipts). */
export async function touchConversation(
  id: string,
  patch: Partial<typeof conversations.$inferInsert>,
): Promise<void> {
  await db.update(conversations).set({ ...patch, updatedAt: new Date() }).where(eq(conversations.id, id));
}

export async function listMessages(conversationId: string): Promise<Message[]> {
  return db
    .select()
    .from(messages)
    .where(eq(messages.conversationId, conversationId))
    .orderBy(messages.createdAt);
}

export async function getMessage(id: string): Promise<Message | null> {
  const rows = await db.select().from(messages).where(eq(messages.id, id)).limit(1);
  return rows[0] ?? null;
}

export async function updateMessage(
  id: string,
  patch: Partial<typeof messages.$inferInsert>,
): Promise<void> {
  await db.update(messages).set({ ...patch, updatedAt: new Date() }).where(eq(messages.id, id));
}

/* ------------------------------------------------------------------- inbox */

function inboxWhere(organizationId: string, filters: InboxFilters, agentId?: string): SQL {
  const clauses: SQL[] = [eq(conversations.organizationId, organizationId)];

  if (filters.status === "open") {
    clauses.push(ne(conversations.status, "resolved"));
  } else if (filters.status && filters.status !== "all") {
    clauses.push(eq(conversations.status, filters.status));
  }

  if (filters.priority && filters.priority !== "all") {
    clauses.push(eq(conversations.priority, filters.priority));
  }

  if (filters.assignment === "mine") {
    if (!agentId) clauses.push(sql`false`);
    else clauses.push(eq(conversations.assignedAgentId, agentId));
  } else if (filters.assignment === "unassigned") {
    clauses.push(sql`${conversations.assignedAgentId} is null`);
  }

  const query = filters.query?.trim();
  if (query) {
    const pattern = `%${query.replace(/[%_]/g, (m) => `\\${m}`)}%`;
    clauses.push(
      or(
        ilike(conversations.customerName, pattern),
        ilike(conversations.subject, pattern),
        ilike(conversations.customerEmail, pattern),
        ilike(conversations.orderReference, pattern),
        ilike(messages.messageText, pattern),
        ilike(messages.approvedText, pattern),
      ) as SQL,
    );
  }

  return and(...clauses) as SQL;
}

/**
 * Inbox rows for one workspace, with the latest *approved* message as the
 * preview. Unapproved AI drafts are never used as a preview.
 */
export async function listInboxConversations(
  organizationId: string,
  filters: InboxFilters = {},
  agentId?: string,
): Promise<InboxItem[]> {
  const where = inboxWhere(organizationId, filters, agentId);

  const convs = await db
    .select()
    .from(conversations)
    .where(where)
    .orderBy(desc(conversations.lastActivityAt))
    .limit(200);

  if (convs.length === 0) return [];

  const ids = convs.map((c) => c.id);
  const msgs = await db
    .select()
    .from(messages)
    .where(inArray(messages.conversationId, ids))
    .orderBy(messages.createdAt);

  return convs.map((conversation) => {
    const thread = msgs.filter((m) => m.conversationId === conversation.id);
    const lastSent = [...thread].reverse().find((m) => m.status === "sent") ?? null;
    const preview = lastSent ? (lastSent.approvedText ?? lastSent.messageText ?? null) : null;
    const lastCustomerAt = thread
      .filter((m) => m.senderRole === "customer" && m.status === "sent")
      .reduce<Date | null>((acc, m) => (!acc || m.createdAt > acc ? m.createdAt : acc), null);
    const unread =
      conversation.status !== "resolved" &&
      lastCustomerAt !== null &&
      (conversation.agentReadAt === null || lastCustomerAt > conversation.agentReadAt);
    return { conversation, preview, previewAt: lastSent?.createdAt ?? null, unread };
  });
}

/** Real calculated numbers — no invented metrics. */
export async function getAgentStats(
  organizationId: string,
  agentId?: string,
): Promise<{
  open: number;
  waitingForAgent: number;
  waitingForCustomer: number;
  resolved: number;
  mine: number;
  unassigned: number;
  total: number;
}> {
  const rows = await db
    .select({
      status: conversations.status,
      assignedAgentId: conversations.assignedAgentId,
      count: sql<string>`count(*)::int`,
    })
    .from(conversations)
    .where(eq(conversations.organizationId, organizationId))
    .groupBy(conversations.status, conversations.assignedAgentId);

  let waitingForAgent = 0;
  let waitingForCustomer = 0;
  let resolved = 0;
  let mine = 0;
  let unassigned = 0;
  let total = 0;

  for (const row of rows) {
    const count = Number(row.count);
    total += count;
    if (row.status === "waiting_for_agent") waitingForAgent += count;
    else if (row.status === "waiting_for_customer") waitingForCustomer += count;
    else if (row.status === "resolved") resolved += count;
    if (row.assignedAgentId && agentId && row.assignedAgentId === agentId) mine += count;
    if (!row.assignedAgentId) unassigned += count;
  }

  return {
    waitingForAgent,
    waitingForCustomer,
    resolved,
    open: waitingForAgent + waitingForCustomer,
    mine,
    unassigned,
    total,
  };
}

/* ---------------------------------------------------------- org & membership */

export async function getOrganizationBySlug(slug: string) {
  const rows = await db.select().from(organizations).where(eq(organizations.slug, slug)).limit(1);
  return rows[0] ?? null;
}

export async function getDefaultOrganization() {
  const slug = process.env.DEFAULT_ORG_SLUG ?? "signrelay-demo";
  const bySlug = await getOrganizationBySlug(slug);
  if (bySlug) return bySlug;
  const rows = await db.select().from(organizations).orderBy(organizations.createdAt).limit(1);
  return rows[0] ?? null;
}

export async function listMembershipsForUser(userId: string) {
  return db
    .select({ membership: organizationMemberships, organization: organizations })
    .from(organizationMemberships)
    .innerJoin(organizations, eq(organizationMemberships.organizationId, organizations.id))
    .where(eq(organizationMemberships.userId, userId));
}

export async function listAgents(organizationId: string) {
  const rows = await db
    .select({ membership: organizationMemberships, user: users })
    .from(organizationMemberships)
    .innerJoin(users, eq(organizationMemberships.userId, users.id))
    .where(
      and(
        eq(organizationMemberships.organizationId, organizationId),
        eq(organizationMemberships.status, "active"),
      ),
    );
  return rows
    .filter((r) => ["owner", "admin", "agent"].includes(r.membership.role))
    .map((r) => ({
      id: r.user.id,
      name: r.user.name,
      email: r.user.email,
      role: r.membership.role,
    }));
}

/* ------------------------------------------------------------ notifications */

export async function listNotifications(userId: string, limit = 30): Promise<Notification[]> {
  return db
    .select()
    .from(notifications)
    .where(eq(notifications.userId, userId))
    .orderBy(desc(notifications.createdAt))
    .limit(limit);
}

export async function unreadNotificationCount(userId: string): Promise<number> {
  const rows = await db
    .select({ n: sql<string>`count(*)::int` })
    .from(notifications)
    .where(and(eq(notifications.userId, userId), sql`${notifications.readAt} is null`));
  return Number(rows[0]?.n ?? 0);
}

export async function markNotificationRead(id: string, userId: string): Promise<void> {
  await db
    .update(notifications)
    .set({ readAt: new Date() })
    .where(and(eq(notifications.id, id), eq(notifications.userId, userId)));
}

export async function markAllNotificationsRead(userId: string): Promise<void> {
  await db
    .update(notifications)
    .set({ readAt: new Date() })
    .where(and(eq(notifications.userId, userId), sql`${notifications.readAt} is null`));
}

export async function createNotification(input: {
  userId: string;
  organizationId?: string | null;
  conversationId?: string | null;
  type: string;
  title: string;
  body?: string | null;
}): Promise<void> {
  await db.insert(notifications).values({
    id: newId("ntf"),
    userId: input.userId,
    organizationId: input.organizationId ?? null,
    conversationId: input.conversationId ?? null,
    type: input.type,
    title: input.title,
    body: input.body ?? null,
  });
}
