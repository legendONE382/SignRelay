"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Check, Copy, Link2, Mail, Plus, X } from "lucide-react";

type Invitation = {
  id: string;
  email: string;
  role: string;
  expiresAt: string;
  createdAt: string;
};

/**
 * Administrator-controlled staff provisioning.
 *
 * No email provider is configured in this deployment, so SignRelay returns the
 * single-use link for the administrator to pass on themselves — it never claims
 * to have sent mail it cannot send.
 */
export function InviteForm({ initial, canInviteAdmin }: { initial: Invitation[]; canInviteAdmin: boolean }) {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [role, setRole] = useState("agent");
  const [list, setList] = useState<Invitation[]>(initial);
  const [created, setCreated] = useState<{ url: string; email: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    setCreated(null);
    setCopied(false);
    try {
      const res = await fetch("/api/auth/invite", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: email.trim(), role }),
      });
      const data = (await res.json()) as {
        error?: string;
        inviteUrl?: string;
        invitation?: Invitation;
      };
      if (!res.ok) {
        setError(data.error ?? "The invitation could not be created.");
        return;
      }
      setCreated({ url: data.inviteUrl ?? "", email: data.invitation?.email ?? email });
      setEmail("");
      if (data.invitation) setList((prev) => [data.invitation as Invitation, ...prev]);
      router.refresh();
    } catch {
      setError("We could not reach SignRelay. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  async function revoke(id: string) {
    setError(null);
    try {
      const res = await fetch("/api/auth/invite", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id }),
      });
      if (!res.ok) {
        const data = (await res.json()) as { error?: string };
        setError(data.error ?? "The invitation could not be revoked.");
        return;
      }
      setList((prev) => prev.filter((i) => i.id !== id));
      router.refresh();
    } catch {
      setError("We could not reach SignRelay.");
    }
  }

  async function copy() {
    if (!created) return;
    try {
      await navigator.clipboard.writeText(created.url);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setError("Copy failed — select the link manually.");
    }
  }

  return (
    <div className="space-y-6">
      <form onSubmit={submit} noValidate className="card p-5">
        <h2 className="text-[17px] font-semibold text-ink">Invite a support agent</h2>
        <p className="mt-1.5 text-[14px] leading-relaxed text-muted">
          Agents cannot register themselves. An administrator creates a single-use invitation
          that expires after 72 hours.
        </p>

        {error ? (
          <div
            className="mt-4 rounded-[10px] border border-[#f3cfcb] bg-red-soft px-4 py-3 text-sm text-red"
            role="alert"
          >
            {error}
          </div>
        ) : null}

        <div className="mt-4 grid gap-4 sm:grid-cols-[1fr_auto_auto]">
          <div className="field">
            <label className="label" htmlFor="invite-email">
              Email address
            </label>
            <input
              id="invite-email"
              type="email"
              className="input"
              placeholder="agent@business.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              aria-invalid={Boolean(error)}
              required
            />
          </div>
          <div className="field">
            <label className="label" htmlFor="invite-role">
              Role
            </label>
            <select
              id="invite-role"
              className="select"
              value={role}
              onChange={(e) => setRole(e.target.value)}
            >
              <option value="agent">Agent</option>
              <option value="viewer">Viewer (read only)</option>
              {canInviteAdmin ? <option value="admin">Administrator</option> : null}
            </select>
          </div>
          <div className="flex items-end">
            <button type="submit" className="btn btn-primary w-full sm:w-auto" disabled={busy}>
              <Plus size={16} aria-hidden="true" /> {busy ? "Creating…" : "Create link"}
            </button>
          </div>
        </div>

        {created ? (
          <div
            className="mt-4 rounded-[10px] border border-[#c9e2d1] bg-green-soft p-4"
            role="status"
          >
            <p className="flex items-center gap-2 text-sm font-semibold text-green">
              <Mail size={15} aria-hidden="true" /> Invitation for {created.email} created
            </p>
            <p className="mt-1.5 text-[13.5px] leading-relaxed text-green">
              No email provider is configured, so nothing was sent. Share this single-use link
              yourself:
            </p>
            <div className="mt-2.5 flex flex-wrap items-center gap-2">
              <code className="mono min-w-0 flex-1 truncate rounded-[8px] border border-[#c9e2d1] bg-white px-3 py-2 text-[12.5px] text-ink">
                {created.url}
              </code>
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => void copy()}>
                {copied ? (
                  <>
                    <Check size={15} aria-hidden="true" /> Copied
                  </>
                ) : (
                  <>
                    <Copy size={15} aria-hidden="true" /> Copy
                  </>
                )}
              </button>
            </div>
          </div>
        ) : null}
      </form>

      <section aria-labelledby="pending-heading">
        <h2 id="pending-heading" className="eyebrow text-muted">
          Pending invitations
        </h2>
        {list.length === 0 ? (
          <div className="card-flat mt-3 px-5 py-8 text-center">
            <Link2 size={20} className="mx-auto text-muted" aria-hidden="true" />
            <p className="mt-2 text-[15px] font-medium text-ink">No pending invitations</p>
            <p className="mt-1 text-[14px] text-muted">
              Create one above when a new agent joins the desk.
            </p>
          </div>
        ) : (
          <ul className="mt-3 divide-y divide-line rounded-card border border-line bg-white">
            {list.map((invitation) => (
              <li
                key={invitation.id}
                className="flex flex-wrap items-center justify-between gap-3 px-4 py-3.5"
              >
                <div className="min-w-0">
                  <p className="truncate text-[15px] font-medium text-ink">{invitation.email}</p>
                  <p className="text-[13px] text-muted">
                    <span className="pill pill-muted mr-2 align-middle">{invitation.role}</span>
                    expires {new Date(invitation.expiresAt).toLocaleString()}
                  </p>
                </div>
                <button
                  type="button"
                  className="btn btn-danger btn-sm"
                  onClick={() => void revoke(invitation.id)}
                >
                  <X size={15} aria-hidden="true" /> Revoke
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
