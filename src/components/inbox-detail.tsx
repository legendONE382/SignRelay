"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Check, Lock, Send, Unlock, UserCheck } from "lucide-react";
import { ConfirmDialog } from "@/components/confirm-dialog";
import type { Conversation, Message } from "@/db/schema";
import {
  ISSUE_LABELS,
  PRIORITY_LABELS,
  PRIORITY_TONE,
  STATUS_LABELS,
  formatStamp,
  type IssueCategory,
} from "@/lib/labels";
import { Notice, StatusPill } from "@/components/brand";
import { Thread } from "@/components/thread";

type AgentOption = { id: string; name: string; email: string; role: string };

type Props = {
  conversation: Conversation;
  messages: Message[];
  canViewVideo: boolean;
  agents: AgentOption[];
  currentAgentId: string;
  isOwner: boolean;
};

export function InboxDetail({
  conversation,
  messages,
  canViewVideo,
  agents,
  currentAgentId,
  isOwner,
}: Props) {
  const router = useRouter();
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [actionBusy, setActionBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const sentRef = useRef(false);

  // The server marks the thread read when this view mounts; refresh so the
  // list drops the unread dot without a full reload.
  useEffect(() => {
    if (sentRef.current) return;
    sentRef.current = true;
    const t = window.setTimeout(() => router.refresh(), 80);
    return () => window.clearTimeout(t);
  }, [router]);

  async function sendReply() {
    const value = text.trim();
    if (!value) {
      setError("Write a reply before sending.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/agent/conversations/${conversation.id}/reply`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: value }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(data.error ?? "The reply could not be sent.");
      setText("");
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "The reply could not be sent.");
    } finally {
      setBusy(false);
    }
  }

  async function changeStatus(status: string) {
    setActionBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/agent/conversations/${conversation.id}/status`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(data.error ?? "The status could not be changed.");
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "The status could not be changed.");
    } finally {
      setActionBusy(false);
    }
  }

  async function patch(payload: Record<string, unknown>) {
    setActionBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/agent/conversations/${conversation.id}/status`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(data.error ?? "Could not update this request.");
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update this request.");
    } finally {
      setActionBusy(false);
    }
  }

  const resolved = conversation.status === "resolved";
  const unapproved = messages.length === 0;

  return (
    <div className="flex h-full min-h-0 flex-col">
      <header className="border-b border-line bg-white px-5 py-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="text-[clamp(1.15rem,2.5vw,1.5rem)] font-semibold leading-snug text-ink">
                {conversation.subject}
              </h1>
              <StatusPill
                status={conversation.status}
                label={
                  STATUS_LABELS[conversation.status as keyof typeof STATUS_LABELS] ??
                  conversation.status
                }
              />
              <span className={`pill ${PRIORITY_TONE[conversation.priority as "normal"] ?? "pill-muted"}`}>
                {PRIORITY_LABELS[conversation.priority as "normal"] ?? conversation.priority} priority
              </span>
            </div>

            <dl className="mt-3 flex flex-wrap gap-x-6 gap-y-2 text-[13.5px] text-muted">
              <div>
                <dt className="eyebrow inline">Customer </dt>
                <dd className="inline font-medium text-ink">{conversation.customerName}</dd>
              </div>
              <div>
                <dt className="eyebrow inline">Email </dt>
                <dd className="inline font-medium text-ink">{conversation.customerEmail}</dd>
              </div>
              <div>
                <dt className="eyebrow inline">Issue </dt>
                <dd className="inline font-medium text-ink">
                  {ISSUE_LABELS[conversation.issueCategory as IssueCategory] ??
                    conversation.issueCategory}
                </dd>
              </div>
              {conversation.orderReference ? (
                <div>
                  <dt className="eyebrow inline">Order </dt>
                  <dd className="mono inline font-medium text-ink">{conversation.orderReference}</dd>
                </div>
              ) : null}
              <div>
                <dt className="eyebrow inline">Opened </dt>
                <dd className="inline font-medium text-ink">{formatStamp(conversation.createdAt)}</dd>
              </div>
            </dl>
          </div>

          <div className="flex shrink-0 flex-wrap items-center gap-2">
            <label className="sr-only" htmlFor="status-select">
              Conversation status
            </label>
            <select
              id="status-select"
              className="select min-w-[12.5rem]"
              value={conversation.status}
              disabled={actionBusy}
              onChange={(e) => void changeStatus(e.target.value)}
            >
              <option value="waiting_for_agent">Open — waiting for agent</option>
              <option value="waiting_for_customer">Waiting for customer</option>
              <option value="resolved">Resolved</option>
            </select>
            {resolved ? (
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                disabled={actionBusy}
                onClick={() => void changeStatus("waiting_for_agent")}
              >
                <Unlock size={15} aria-hidden="true" /> Reopen
              </button>
            ) : (
              <button
                type="button"
                className="btn btn-dark btn-sm"
                disabled={actionBusy}
                onClick={() => setConfirming(true)}
              >
                <Check size={15} aria-hidden="true" /> Resolve
              </button>
            )}
          </div>
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-3">
          <label className="flex items-center gap-2 text-[13.5px] text-muted">
            <UserCheck size={15} aria-hidden="true" />
            <span className="eyebrow">Assignee</span>
            <select
              className="select min-w-[11rem] py-1.5 text-[13.5px]"
              value={conversation.assignedAgentId ?? ""}
              disabled={actionBusy}
              onChange={(e) => void patch({ assignedAgentId: e.target.value || null })}
            >
              <option value="">Unassigned</option>
              {agents.map((agent) => (
                <option key={agent.id} value={agent.id}>
                  {agent.name}
                </option>
              ))}
            </select>
          </label>

          <label className="flex items-center gap-2 text-[13.5px] text-muted">
            <span className="eyebrow">Priority</span>
            <select
              className="select min-w-[8rem] py-1.5 text-[13.5px]"
              value={conversation.priority}
              disabled={actionBusy}
              onChange={(e) => void patch({ priority: e.target.value })}
            >
              {(["low", "normal", "high", "urgent"] as const).map((p) => (
                <option key={p} value={p}>
                  {PRIORITY_LABELS[p]}
                </option>
              ))}
            </select>
          </label>

          <span
            className={`pill ${canViewVideo ? "pill-teal" : "pill-muted"}`}
            title="Customers choose separately whether the original recording is shared."
          >
            {canViewVideo ? (
              <>
                <Unlock size={11} aria-hidden="true" /> Original video shared
              </>
            ) : (
              <>
                <Lock size={11} aria-hidden="true" /> Original video not shared
              </>
            )}
          </span>
          <span className="text-[13px] text-muted">
            {canViewVideo
              ? "The customer has explicitly approved sharing this recording."
              : "Only the customer-approved English text is available."}
          </span>
        </div>

        {isOwner ? (
          <p className="mono mt-3 text-[11.5px] text-muted">
            Workspace administrator · full controls available
          </p>
        ) : null}
      </header>

      {conversation.description ? (
        <div className="border-b border-line bg-paper-2 px-5 py-3.5">
          <p className="eyebrow text-muted">Customer&apos;s short description</p>
          <p className="mt-1.5 text-[14.5px] leading-relaxed text-ink">{conversation.description}</p>
        </div>
      ) : null}

      <div className="min-h-0 flex-1 overflow-y-auto px-5 py-5">
        {unapproved ? (
          <div className="mx-auto max-w-lg rounded-card border border-dashed border-line-strong bg-white px-6 py-10 text-center">
            <p className="text-[15.5px] font-semibold text-ink">
              No approved customer message yet
            </p>
            <p className="mt-2 text-[14.5px] leading-relaxed text-muted">
              SignRelay only shows messages the customer has reviewed and approved. Anything still
              being translated stays on their side of the conversation until they send it.
            </p>
          </div>
        ) : (
          <Thread
            messages={messages}
            viewer="agent"
            customerName={conversation.customerName}
            canViewVideo={canViewVideo}
          />
        )}
      </div>

      <footer className="border-t border-line bg-white px-5 py-4">
        {error ? (
          <div className="mb-3">
            <Notice tone="red">{error}</Notice>
          </div>
        ) : null}

        <label className="label" htmlFor="agent-reply">
          Reply to {conversation.customerName.split(" ")[0]}
        </label>
        <textarea
          id="agent-reply"
          className="textarea"
          rows={4}
          maxLength={4000}
          placeholder="Write your response in English. The customer reads it in SignRelay — no phone call needed."
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            setError(null);
          }}
          onKeyDown={(e) => {
            if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
              e.preventDefault();
              void sendReply();
            }
          }}
        />
        <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
          <p className="text-[13px] text-muted">{text.length}/4000 · Ctrl/⌘ + Enter to send</p>
          <div className="flex gap-2.5">
            {conversation.status !== "waiting_for_customer" && !resolved ? (
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                disabled={actionBusy}
                onClick={() => void changeStatus("waiting_for_customer")}
              >
                Mark waiting for customer
              </button>
            ) : null}
            <button
              type="button"
              className="btn btn-primary"
              disabled={busy || !text.trim() || resolved}
              onClick={() => void sendReply()}
            >
              <Send size={16} aria-hidden="true" /> {busy ? "Sending…" : "Send reply"}
            </button>
          </div>
        </div>

        <p className="mt-3 border-t border-line pt-3 text-[12.5px] leading-relaxed text-muted">
          Replies are written English only — SignRelay does not generate ASL video. Reopening a
          resolved request moves it back into the open queue.
        </p>
      </footer>

      <ConfirmDialog
        open={confirming}
        title="Mark this request as resolved?"
        body={`${conversation.customerName} will be told the request is resolved. They can still reopen it by replying, and you can reopen it from the status menu at any time.`}
        confirmLabel="Mark resolved"
        busy={actionBusy}
        onConfirm={() => {
          setConfirming(false);
          void changeStatus("resolved");
        }}
        onCancel={() => setConfirming(false)}
      />
    </div>
  );
}
