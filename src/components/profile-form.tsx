"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Check, Save } from "lucide-react";

export function ProfileForm({ initial }: { initial: { name: string; email: string } }) {
  const router = useRouter();
  const [name, setName] = useState(initial.name);
  const [email, setEmail] = useState(initial.email);
  const [currentPassword, setCurrentPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);

  const emailChanged = email.trim().toLowerCase() !== initial.email.toLowerCase();

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    setSaved(false);
    try {
      const res = await fetch("/api/auth/profile", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: name.trim(),
          email: email.trim(),
          currentPassword: emailChanged ? currentPassword : undefined,
        }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        setError(data.error ?? "Your profile could not be updated.");
        return;
      }
      setSaved(true);
      setCurrentPassword("");
      router.refresh();
    } catch {
      setError("We could not reach SignRelay. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} noValidate className="card p-5">
      {error ? (
        <div
          className="mb-4 rounded-[10px] border border-[#f3cfcb] bg-red-soft px-4 py-3 text-sm text-red"
          role="alert"
        >
          {error}
        </div>
      ) : null}
      {saved ? (
        <div
          className="mb-4 flex items-center gap-2 rounded-[10px] border border-[#c9e2d1] bg-green-soft px-4 py-3 text-sm text-green"
          role="status"
        >
          <Check size={16} aria-hidden="true" /> Profile saved.
        </div>
      ) : null}

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="field">
          <label className="label" htmlFor="profile-name">
            Name
          </label>
          <input
            id="profile-name"
            className="input"
            value={name}
            onChange={(e) => setName(e.target.value)}
            autoComplete="name"
            required
          />
        </div>
        <div className="field">
          <label className="label" htmlFor="profile-email">
            Email address
          </label>
          <input
            id="profile-email"
            type="email"
            className="input"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            autoComplete="email"
            aria-describedby="profile-email-hint"
            required
          />
          <p className="hint" id="profile-email-hint">
            {emailChanged
              ? "Changing your email requires your current password."
              : "Used by the agent if they need to send you files or confirmations."}
          </p>
        </div>

        {emailChanged ? (
          <div className="field sm:col-span-2">
            <label className="label" htmlFor="profile-password">
              Current password <span className="text-red">required to change email</span>
            </label>
            <input
              id="profile-password"
              type="password"
              className="input"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              autoComplete="current-password"
              aria-invalid={Boolean(error && !currentPassword)}
            />
          </div>
        ) : null}
      </div>

      <button type="submit" className="btn btn-primary mt-5" disabled={busy}>
        <Save size={16} aria-hidden="true" /> {busy ? "Saving…" : "Save profile"}
      </button>
    </form>
  );
}
