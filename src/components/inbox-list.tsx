"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Search, SearchX } from "lucide-react";
import type { Conversation } from "@/db/schema";
import {
  ISSUE_LABELS,
  PRIORITY_LABELS,
  STATUS_LABELS,
  formatRelativeTime,
  type IssueCategory,
} from "@/lib/labels";
import { StatusPill } from "@/components/brand";

export type InboxRow = {
  conversation: Conversation;
  preview: string | null;
  previewAt: Date | null;
  unread: boolean;
};

type StatusKey = "all" | "open" | "waiting_for_agent" | "waiting_for_customer" | "resolved";
type PriorityKey = "all" | "low" | "normal" | "high" | "urgent";
type AssignKey = "all" | "mine" | "unassigned";

const STATUSES: Array<{ key: StatusKey; label: string }> = [
  { key: "all", label: "All" },
  { key: "open", label: "Open" },
  { key: "waiting_for_agent", label: "Waiting for agent" },
  { key: "waiting_for_customer", label: "Waiting for customer" },
  { key: "resolved", label: "Resolved" },
];

const PRIORITIES: Array<{ key: PriorityKey; label: string }> = [
  { key: "all", label: "Any priority" },
  { key: "urgent", label: "Urgent" },
  { key: "high", label: "High" },
  { key: "normal", label: "Normal" },
  { key: "low", label: "Low" },
];

const ASSIGNMENTS: Array<{ key: AssignKey; label: string }> = [
  { key: "all", label: "Anyone" },
  { key: "mine", label: "Assigned to me" },
  { key: "unassigned", label: "Unassigned" },
];

function matches(
  row: InboxRow,
  status: StatusKey,
  priority: PriorityKey,
  assignment: AssignKey,
  query: string,
  agentId: string,
): boolean {
  const { conversation } = row;

  if (status === "open") {
    if (conversation.status === "resolved") return false;
  } else if (status !== "all" && conversation.status !== status) {
    return false;
  }

  if (priority !== "all" && conversation.priority !== priority) return false;
  if (assignment === "mine" && conversation.assignedAgentId !== agentId) return false;
  if (assignment === "unassigned" && conversation.assignedAgentId) return false;

  if (!query) return true;
  const haystack = [
    conversation.customerName,
    conversation.customerEmail,
    conversation.subject,
    conversation.orderReference ?? "",
    PRIORITY_LABELS[conversation.priority as "normal"] ?? conversation.priority,
    row.preview ?? "",
    ISSUE_LABELS[conversation.issueCategory as IssueCategory] ?? conversation.issueCategory,
  ]
    .join(" ")
    .toLowerCase();
  return haystack.includes(query);
}

export function InboxList({
  items,
  currentAgentId,
}: {
  items: InboxRow[];
  currentAgentId: string;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const selectedId = pathname.startsWith("/inbox/") ? pathname.split("/")[2] : undefined;

  const searchParams = useSearchParams();
  const view = searchParams.get("view");

  // The desk sidebar links here with ?view=… so navigation and filters agree.
  const initialStatus: StatusKey =
    view === "open" || view === "waiting" || view === "resolved" ? "open" : "all";
  const initialAssignment: AssignKey = view === "mine" ? "mine" : "all";

  const [status, setStatus] = useState<StatusKey>(
    view === "waiting" ? "waiting_for_agent" : initialStatus,
  );
  const [priority, setPriority] = useState<PriorityKey>("all");
  const [assignment, setAssignment] = useState<AssignKey>(initialAssignment);
  const [query, setQuery] = useState("");
  const normalised = useMemo(() => query.trim().toLowerCase(), [query]);

  const visible = items.filter((row) =>
    matches(row, status, priority, assignment, normalised, currentAgentId),
  );

  const resetAll = () => {
    setStatus("all");
    setPriority("all");
    setAssignment("all");
    setQuery("");
  };

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="border-b border-line px-4 py-3.5">
        <label className="label" htmlFor="inbox-search">
          Search conversations
        </label>
        <div className="relative">
          <Search
            size={16}
            className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted"
            aria-hidden="true"
          />
          <input
            id="inbox-search"
            type="search"
            className="input pl-9"
            placeholder="Name, order, subject…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>

        <div className="mt-3 flex flex-wrap gap-1.5" role="group" aria-label="Filter by status">
          {STATUSES.map((option) => (
            <button
              key={option.key}
              type="button"
              aria-pressed={status === option.key}
              onClick={() => setStatus(option.key)}
              className={`rounded-full border px-3 py-1.5 text-[12.5px] font-medium transition-colors ${
                status === option.key
                  ? "border-signal bg-signal text-white"
                  : "border-line-strong bg-white text-muted hover:border-navy hover:text-ink"
              }`}
            >
              {option.label}
            </button>
          ))}
        </div>

        <div className="mt-2.5 grid grid-cols-2 gap-2">
          <label className="sr-only" htmlFor="inbox-priority">
            Filter by priority
          </label>
          <select
            id="inbox-priority"
            className="select py-2 text-[13px]"
            value={priority}
            onChange={(e) => setPriority(e.target.value as PriorityKey)}
          >
            {PRIORITIES.map((option) => (
              <option key={option.key} value={option.key}>
                {option.label}
              </option>
            ))}
          </select>
          <label className="sr-only" htmlFor="inbox-assignment">
            Filter by assignment
          </label>
          <select
            id="inbox-assignment"
            className="select py-2 text-[13px]"
            value={assignment}
            onChange={(e) => setAssignment(e.target.value as AssignKey)}
          >
            {ASSIGNMENTS.map((option) => (
              <option key={option.key} value={option.key}>
                {option.label}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto">
        {visible.length === 0 ? (
          <div className="px-5 py-10 text-center">
            <SearchX size={24} className="mx-auto text-muted" aria-hidden="true" />
            <p className="mt-3 text-[15px] font-semibold text-ink">No conversations match</p>
            <p className="mt-1.5 text-[14px] leading-relaxed text-muted">
              {query || status !== "all" || priority !== "all" || assignment !== "all"
                ? "Try different filters, or clear them to see everything."
                : "There is nothing in this workspace yet."}
            </p>
            <button type="button" className="btn btn-secondary btn-sm mt-4" onClick={resetAll}>
              Clear filters
            </button>
          </div>
        ) : (
          <ul className="divide-y divide-line">
            {visible.map((row) => {
              const { conversation } = row;
              const selected = selectedId === conversation.id;
              return (
                <li key={conversation.id}>
                  <button
                    type="button"
                    onClick={() => router.push(`/inbox/${conversation.id}`)}
                    aria-current={selected ? "true" : undefined}
                    className={`block w-full px-4 py-3.5 text-left transition-colors ${
                      selected ? "bg-signal-soft" : "bg-white hover:bg-paper-2"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2.5">
                      <span className="flex min-w-0 items-center gap-2">
                        {row.unread ? (
                          <span
                            className="h-2 w-2 shrink-0 rounded-full bg-signal"
                            aria-label="Unread"
                          />
                        ) : null}
                        <span
                          className={`truncate text-[15px] text-ink ${
                            row.unread ? "font-semibold" : "font-medium"
                          }`}
                        >
                          {conversation.customerName}
                        </span>
                      </span>
                      <span className="mono shrink-0 text-[11px] text-muted">
                        {row.previewAt ? formatRelativeTime(row.previewAt) : ""}
                      </span>
                    </div>

                    <p className="mt-1 truncate text-[14px] font-medium text-navy-2">
                      {conversation.subject}
                    </p>
                    <p className="mt-1 line-clamp-2 text-[13.5px] leading-snug text-muted">
                      {row.preview ?? "No approved message yet."}
                    </p>

                    <div className="mt-2 flex flex-wrap items-center gap-1.5">
                      <StatusPill
                        status={conversation.status}
                        label={
                          STATUS_LABELS[conversation.status as keyof typeof STATUS_LABELS] ??
                          conversation.status
                        }
                      />
                      <span className="pill pill-muted">
                        {ISSUE_LABELS[conversation.issueCategory as IssueCategory] ??
                          conversation.issueCategory}
                      </span>
                      {conversation.priority !== "normal" ? (
                        <span
                          className={`pill ${
                            conversation.priority === "urgent"
                              ? "pill-red"
                              : conversation.priority === "high"
                                ? "pill-signal"
                                : "pill-muted"
                          }`}
                        >
                          {PRIORITY_LABELS[conversation.priority as "normal"] ??
                            conversation.priority}
                        </span>
                      ) : null}
                      {conversation.source === "seed" ? (
                        <span className="mono text-[10.5px] uppercase tracking-wider text-amber">
                          demo
                        </span>
                      ) : null}
                    </div>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <div className="border-t border-line px-4 py-3">
        <Link href="/inbox" className="text-[13px] font-medium text-signal link-underline">
          Clear selection
        </Link>
      </div>
    </div>
  );
}
