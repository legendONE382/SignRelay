import type {
  ConversationStatus,
  IssueCategory,
  JobStatus,
  NotificationType,
  Priority,
} from "@/db/schema";

export type { IssueCategory };

export const ISSUE_LABELS: Record<IssueCategory, string> = {
  wrong_item: "Wrong item received",
  delivery_problem: "Delivery problem",
  damaged_product: "Damaged product",
  refund_request: "Refund request",
  missing_item: "Missing item",
  other: "Other",
};

export const STATUS_LABELS: Record<ConversationStatus, string> = {
  waiting_for_agent: "Waiting for agent",
  waiting_for_customer: "Waiting for customer",
  resolved: "Resolved",
};

export const PRIORITY_LABELS: Record<Priority, string> = {
  low: "Low",
  normal: "Normal",
  high: "High",
  urgent: "Urgent",
};

export const PRIORITY_TONE: Record<Priority, string> = {
  low: "pill-muted",
  normal: "pill-muted",
  high: "pill-signal",
  urgent: "pill-red",
};

export const JOB_STATUS_LABELS: Record<JobStatus, string> = {
  queued: "Queued",
  uploading: "Uploading",
  uploaded: "Uploaded",
  processing: "Processing",
  completed: "Completed",
  failed: "Failed",
  canceled: "Canceled",
};

export const NOTIFICATION_LABELS: Record<NotificationType, string> = {
  agent_reply: "New reply from support",
  new_customer_message: "New customer message",
  translation_completed: "Translation ready for review",
  translation_failed: "Translation failed",
  conversation_resolved: "Request resolved",
  conversation_reopened: "Request reopened",
  assigned: "Assigned to you",
};

export function statusPillClass(status: string): string {
  switch (status) {
    case "waiting_for_agent":
      return "pill-amber";
    case "waiting_for_customer":
      return "pill-signal";
    case "resolved":
      return "pill-green";
    case "processing":
    case "uploading":
    case "uploaded":
      return "pill-teal";
    case "queued":
      return "pill-muted";
    case "awaiting_review":
      return "pill-signal";
    case "failed":
      return "pill-red";
    case "completed":
      return "pill-green";
    case "canceled":
      return "pill-muted";
    default:
      return "pill-muted";
  }
}

export function formatRelativeTime(iso: Date | string): string {
  const date = typeof iso === "string" ? new Date(iso) : iso;
  const diff = Date.now() - date.getTime();
  const minutes = Math.round(diff / 60000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} hr ago`;
  const days = Math.round(hours / 24);
  if (days === 1) return "yesterday";
  if (days < 7) return `${days} days ago`;
  return date.toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

export function formatClock(iso: Date | string): string {
  const date = typeof iso === "string" ? new Date(iso) : iso;
  return date.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
}

export function formatStamp(iso: Date | string): string {
  const date = typeof iso === "string" ? new Date(iso) : iso;
  return date.toLocaleString("en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
