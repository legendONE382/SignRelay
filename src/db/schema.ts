import {
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";

/**
 * SignRelay data model — multi-tenant, organised around an Organization
 * (a business workspace) so the authorization layer can be tenant-aware from
 * day one even though the hackathon demo uses a single workspace.
 *
 * Principles enforced here:
 *  - Neon stores relational data only. Video blobs live in the storage layer.
 *  - Every conversation belongs to exactly one organization and one customer.
 *  - Agents only reach conversations through an active membership row.
 *  - Consent, approval and audit are first-class rows, not implicit flags.
 */

/* ------------------------------------------------------------------ enums */

export const USER_ROLES = ["customer", "agent", "admin"] as const;
export type UserRole = (typeof USER_ROLES)[number];

export const USER_STATUSES = ["active", "invited", "suspended"] as const;
export type UserStatus = (typeof USER_STATUSES)[number];

export const MEMBER_ROLES = ["owner", "admin", "agent", "viewer", "customer"] as const;
export type MemberRole = (typeof MEMBER_ROLES)[number];

export const CONVERSATION_STATUSES = [
  "waiting_for_agent",
  "waiting_for_customer",
  "resolved",
] as const;
export type ConversationStatus = (typeof CONVERSATION_STATUSES)[number];

export const PRIORITIES = ["low", "normal", "high", "urgent"] as const;
export type Priority = (typeof PRIORITIES)[number];

export const ISSUE_CATEGORIES = [
  "wrong_item",
  "delivery_problem",
  "damaged_product",
  "refund_request",
  "missing_item",
  "other",
] as const;
export type IssueCategory = (typeof ISSUE_CATEGORIES)[number];

export const MESSAGE_SENDERS = ["customer", "agent"] as const;
export const MESSAGE_TYPES = ["signed_video", "text"] as const;
export const MESSAGE_STATUSES = [
  "processing",
  "awaiting_review",
  /** Customer approved the translation; it is not delivered anywhere yet. */
  "approved",
  /** Delivered to an integrated SignRelay inbox. */
  "sent",
  "failed",
] as const;
export type MessageStatus = (typeof MESSAGE_STATUSES)[number];

/** How an approved message leaves SignRelay. */
export const DELIVERY_CHANNELS = ["email", "whatsapp", "inbox"] as const;
export type DeliveryChannel = (typeof DELIVERY_CHANNELS)[number];

/**
 * Honest delivery statuses. `opened_externally` means the customer's own
 * Email/WhatsApp application opened with the draft prefilled — SignRelay
 * never claims the message was delivered. Only `confirmed_sent` (the customer
 * said they pressed Send) and `delivered_to_inbox` (SignRelay itself delivered
 * it) are allowed to sound conclusive.
 */
export const DELIVERY_STATUSES = [
  "draft_prepared",
  "opened_externally",
  "confirmed_sent",
  "delivered_to_inbox",
] as const;
export type DeliveryStatus = (typeof DELIVERY_STATUSES)[number];

/** Canonical provider-job lifecycle, as documented by Sign-Speak. */
export const JOB_STATUSES = [
  "queued",
  "uploading",
  "uploaded",
  "processing",
  "completed",
  "failed",
  "canceled",
] as const;
export type JobStatus = (typeof JOB_STATUSES)[number];

export const TERMINAL_JOB_STATUSES: JobStatus[] = ["completed", "failed", "canceled"];

export const NOTIFICATION_TYPES = [
  "agent_reply",
  "new_customer_message",
  "translation_completed",
  "translation_failed",
  "conversation_resolved",
  "conversation_reopened",
  "assigned",
] as const;
export type NotificationType = (typeof NOTIFICATION_TYPES)[number];

/* ----------------------------------------------------------- organizations */

export const organizations = pgTable(
  "organizations",
  {
    id: text("id").primaryKey(),
    name: text("name").notNull(),
    slug: text("slug").notNull().unique(),
    description: text("description"),
    settings: jsonb("settings")
      .$type<{ supportEmail?: string; autoAssign?: boolean; signature?: string }>()
      .notNull()
      .default({}),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("organizations_slug_idx").on(t.slug)],
);

/* ------------------------------------------------------------------ users */

export const users = pgTable(
  "users",
  {
    id: text("id").primaryKey(),
    name: text("name").notNull(),
    email: text("email").notNull(),
    /** scrypt hash produced by src/lib/password.ts — never a plaintext password. */
    passwordHash: text("password_hash").notNull(),
    role: text("role").notNull().default("customer"),
    status: text("status").notNull().default("active"),
    lastLoginAt: timestamp("last_login_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("users_email_key").on(t.email), index("users_role_idx").on(t.role)],
);

/* --------------------------------------------------------------- sessions */

export const sessions = pgTable(
  "sessions",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    /** SHA-256 of the opaque cookie token. The raw token never hits the DB. */
    tokenHash: text("token_hash").notNull().unique(),
    /** Per-session token used to double-submit CSRF protection. */
    csrfToken: text("csrf_token").notNull(),
    userAgent: text("user_agent"),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    lastSeenAt: timestamp("last_seen_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("sessions_user_idx").on(t.userId),
    index("sessions_expiry_idx").on(t.expiresAt),
  ],
);

/* ------------------------------------------------------- org memberships */

export const organizationMemberships = pgTable(
  "organization_memberships",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    role: text("role").notNull().default("agent"),
    status: text("status").notNull().default("active"),
    invitedBy: text("invited_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("membership_org_user_key").on(t.organizationId, t.userId),
    index("membership_user_idx").on(t.userId),
  ],
);

/** Administrator-controlled provisioning — agents can never self-register. */
export const invitations = pgTable(
  "invitations",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    email: text("email").notNull(),
    role: text("role").notNull().default("agent"),
    tokenHash: text("token_hash").notNull().unique(),
    invitedBy: text("invited_by").references(() => users.id, { onDelete: "set null" }),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    acceptedAt: timestamp("accepted_at", { withTimezone: true }),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("invitations_org_idx").on(t.organizationId), index("invitations_email_idx").on(t.email)],
);

/* ------------------------------------------------------------ conversations */

export const conversations = pgTable(
  "conversations",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    customerId: text("customer_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    assignedAgentId: text("assigned_agent_id").references(() => users.id, {
      onDelete: "set null",
    }),

    customerName: text("customer_name").notNull(),
    customerEmail: text("customer_email").notNull(),
    orderReference: text("order_reference"),
    issueCategory: text("issue_category").notNull(),
    subject: text("subject").notNull(),
    description: text("description"),
    /** Customer's preferred way of continuing the conversation. */
    preferredContact: text("preferred_contact").notNull().default("video"),

    status: text("status").notNull().default("waiting_for_agent"),
    priority: text("priority").notNull().default("normal"),
    videoSharingConsent: boolean("video_sharing_consent").notNull().default(false),
    agentReadAt: timestamp("agent_read_at", { withTimezone: true }),
    customerReadAt: timestamp("customer_read_at", { withTimezone: true }),
    lastActivityAt: timestamp("last_activity_at", { withTimezone: true }).notNull().defaultNow(),
    /** `seed` rows are the labelled demo dataset, never presented as real users. */
    source: text("source").notNull().default("live"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("conversations_org_status_idx").on(t.organizationId, t.status),
    index("conversations_customer_idx").on(t.customerId),
    index("conversations_agent_idx").on(t.assignedAgentId),
    index("conversations_activity_idx").on(t.lastActivityAt),
    index("conversations_priority_idx").on(t.priority),
  ],
);

/* ---------------------------------------------------------------- messages */

export const messages = pgTable(
  "messages",
  {
    id: text("id").primaryKey(),
    conversationId: text("conversation_id")
      .notNull()
      .references(() => conversations.id, { onDelete: "cascade" }),
    senderId: text("sender_id").references(() => users.id, { onDelete: "set null" }),
    senderRole: text("sender_role").notNull(),
    messageType: text("message_type").notNull(),
    status: text("status").notNull().default("sent"),

    /**
     * Reference into the private storage layer (local key or S3 object key).
     * A path, never a public URL. Neon never stores video bytes.
     */
    originalVideoReference: text("original_video_reference"),
    originalVideoMime: text("original_video_mime"),
    originalVideoBytes: text("original_video_bytes"),
    videoDurationLabel: text("video_duration_label"),

    processingConsent: boolean("processing_consent").notNull().default(false),
    sharedVideo: boolean("shared_video").notNull().default(false),

    draftTranslation: text("draft_translation"),
    approvedText: text("approved_text"),
    messageText: text("message_text"),

    translationJobId: text("translation_job_id"),
    translationStatus: text("translation_status"),
    translationModel: text("translation_model"),
    translationMode: text("translation_mode"),
    approvalTimestamp: timestamp("approval_timestamp", { withTimezone: true }),

    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("messages_conversation_idx").on(t.conversationId, t.createdAt),
    index("messages_status_idx").on(t.status),
    index("messages_sender_idx").on(t.senderId),
  ],
);

/* -------------------------------------------------------- translation jobs */

export const translationJobs = pgTable(
  "translation_jobs",
  {
    id: text("id").primaryKey(),
    messageId: text("message_id")
      .notNull()
      .references(() => messages.id, { onDelete: "cascade" }),

    provider: text("provider").notNull().default("sign-speak"),
    model: text("model").notNull(),
    status: text("status").notNull().default("queued"),
    /** Fine-grained UI step within `status`, persisted so progress survives reloads. */
    stage: text("stage").notNull().default("preparing"),
    stageEnteredAt: timestamp("stage_entered_at", { withTimezone: true }).notNull().defaultNow(),

    providerFileId: text("provider_file_id"),
    providerJobId: text("provider_job_id"),
    idempotencyKey: text("idempotency_key").notNull(),

    attempts: integer("attempts").notNull().default(0),
    nextAttemptAt: timestamp("next_attempt_at", { withTimezone: true }),
    errorCode: text("error_code"),
    errorMessage: text("error_message"),
    /** Provider `request_id`, quoted when contacting support. */
    providerRequestId: text("provider_request_id"),

    resultText: text("result_text"),
    segments: jsonb("segments").$type<Array<{ start: number; end: number; text: string }>>(),

    startedAt: timestamp("started_at", { withTimezone: true }),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("translation_jobs_message_key").on(t.messageId),
    index("translation_jobs_status_idx").on(t.status),
    index("translation_jobs_provider_job_idx").on(t.providerJobId),
  ],
);

/* --------------------------------------------------- outbound deliveries (universal bridge) */

/**
 * A customer-approved message that leaves SignRelay through an external channel
 * (the customer's own Email or WhatsApp application), or through the optional
 * integrated SignRelay inbox.
 *
 * The `draft` is the final text the customer approved and that was prefilled into
 * the external application. SignRelay never claims delivery — only
 * `openedExternallyAt` (the app opened) and the customer's own `confirmedSentAt`
 * (they said they pressed Send) are recorded.
 */
export const outboundDeliveries = pgTable(
  "outbound_deliveries",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    messageId: text("message_id").references(() => messages.id, { onDelete: "set null" }),
    conversationId: text("conversation_id").references(() => conversations.id, { onDelete: "set null" }),

    channel: text("channel").notNull().default("whatsapp"),

    /** Approved translation text the draft was built from. */
    approvedText: text("approved_text").notNull(),
    /** Final draft the customer could edit before handoff. */
    draft: text("draft").notNull(),
    subject: text("subject"),
    referenceNumber: text("reference_number"),

    /** For email/WhatsApp: the business's contact detail. */
    recipient: text("recipient").notNull(),
    normalizedRecipient: text("normalized_recipient"),

    /** The handoff URL that was opened (mailto: or https://wa.me/…). Stored for audit only. */
    handoffUrl: text("handoff_url"),
    status: text("status").notNull().default("draft_prepared"),

    draftPreparedAt: timestamp("draft_prepared_at", { withTimezone: true }).notNull().defaultNow(),
    openedExternallyAt: timestamp("opened_externally_at", { withTimezone: true }),
    confirmedSentAt: timestamp("confirmed_sent_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("outbound_deliveries_user_idx").on(t.userId, t.createdAt),
    index("outbound_deliveries_message_idx").on(t.messageId),
    index("outbound_deliveries_channel_idx").on(t.channel),
  ],
);

/* --------------------------------------------------- translation approvals */

export const translationApprovals = pgTable(
  "translation_approvals",
  {
    id: text("id").primaryKey(),
    messageId: text("message_id")
      .notNull()
      .unique()
      .references(() => messages.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    approvedText: text("approved_text").notNull(),
    /** The AI draft exactly as it stood when the customer approved it. */
    draftSnapshot: text("draft_snapshot"),
    model: text("model"),
    videoSharingConsent: boolean("video_sharing_consent").notNull().default(false),
    approvedAt: timestamp("approved_at", { withTimezone: true }).notNull().defaultNow(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("approvals_user_idx").on(t.userId)],
);

/* ------------------------------------------------------------ notifications */

export const notifications = pgTable(
  "notifications",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    organizationId: text("organization_id").references(() => organizations.id, {
      onDelete: "cascade",
    }),
    conversationId: text("conversation_id").references(() => conversations.id, {
      onDelete: "cascade",
    }),
    type: text("type").notNull(),
    title: text("title").notNull(),
    body: text("body"),
    readAt: timestamp("read_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("notifications_user_idx").on(t.userId, t.readAt),
    index("notifications_conversation_idx").on(t.conversationId),
  ],
);

/* ------------------------------------------------------------ audit records */

export const auditRecords = pgTable(
  "audit_records",
  {
    id: text("id").primaryKey(),
    userId: text("user_id").references(() => users.id, { onDelete: "set null" }),
    organizationId: text("organization_id").references(() => organizations.id, {
      onDelete: "cascade",
    }),
    action: text("action").notNull(),
    resourceType: text("resource_type").notNull(),
    resourceId: text("resource_id"),
    metadata: jsonb("metadata").$type<Record<string, unknown>>().default({}),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("audit_user_idx").on(t.userId),
    index("audit_org_idx").on(t.organizationId),
    index("audit_action_idx").on(t.action),
    index("audit_resource_idx").on(t.resourceType, t.resourceId),
  ],
);

/* ------------------------------------------------------------------ types */

export type Organization = typeof organizations.$inferSelect;
export type NewOrganization = typeof organizations.$inferInsert;
export type User = typeof users.$inferSelect;
export type NewUser = typeof users.$inferInsert;
export type Session = typeof sessions.$inferSelect;
export type Membership = typeof organizationMemberships.$inferSelect;
export type Invitation = typeof invitations.$inferSelect;
export type Conversation = typeof conversations.$inferSelect;
export type NewConversation = typeof conversations.$inferInsert;
export type Message = typeof messages.$inferSelect;
export type NewMessage = typeof messages.$inferInsert;
export type TranslationJob = typeof translationJobs.$inferSelect;
export type NewTranslationJob = typeof translationJobs.$inferInsert;
export type TranslationApproval = typeof translationApprovals.$inferSelect;
export type Notification = typeof notifications.$inferSelect;
export type OutboundDelivery = typeof outboundDeliveries.$inferSelect;
export type NewOutboundDelivery = typeof outboundDeliveries.$inferInsert;
