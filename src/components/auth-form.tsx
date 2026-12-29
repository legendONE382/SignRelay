"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { ArrowRight, KeyRound, LogIn, UserPlus } from "lucide-react";

type Mode = "login" | "register" | "invite";

const COPY: Record<Mode, { title: string; subtitle: string; cta: string; icon: typeof LogIn }> = {
  login: {
    title: "Sign in",
    subtitle: "Customers and support agents use the same sign-in. Your role comes from your account, not from this form.",
    cta: "Sign in",
    icon: LogIn,
  },
  register: {
    title: "Create your account",
    subtitle: "Register to record ASL messages, review translations, and keep every support request in one place.",
    cta: "Create account",
    icon: UserPlus,
  },
  invite: {
    title: "Accept your invitation",
    subtitle: "Choose a name and password to join this workspace as a support agent.",
    cta: "Join workspace",
    icon: KeyRound,
  },
};

export function AuthForm({ mode, token, next }: { mode: Mode; token?: string; next?: string }) {
  const router = useRouter();
  const copy = COPY[mode];
  const Icon = copy.icon;

  const [values, setValues] = useState({ name: "", email: "", password: "", currentPassword: "" });
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  function set(key: keyof typeof values, value: string) {
    setValues((v) => ({ ...v, [key]: value }));
    setFieldErrors((e) => ({ ...e, [key]: "" }));
    setError(null);
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    setFieldErrors({});

    try {
      const endpoint =
        mode === "login"
          ? "/api/auth/login"
          : mode === "register"
            ? "/api/auth/register"
            : "/api/auth/invite/accept";

      const payload =
        mode === "login"
          ? { email: values.email, password: values.password }
          : mode === "register"
            ? { name: values.name, email: values.email, password: values.password }
            : { token, name: values.name, password: values.password };

      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = (await res.json()) as {
        error?: string;
        code?: string;
        user?: { role?: string };
      };

      if (!res.ok) {
        if (res.status === 429) {
          setError(data.error ?? "Too many attempts. Please wait a moment and try again.");
        } else if (data.code === "email_taken") {
          setFieldErrors({ email: "An account already exists for that email address." });
          setError("An account already exists for that email address.");
        } else if (res.status === 401 && mode === "login") {
          setError(data.error ?? "That email address and password combination is not correct.");
        } else {
          setError(data.error ?? "Something went wrong. Please try again.");
        }
        return;
      }

      const role = data.user?.role ?? "customer";
      const destination =
        next && next.startsWith("/") ? next : role === "customer" ? "/customer" : "/inbox";
      router.push(destination);
      router.refresh();
    } catch {
      setError("We could not reach SignRelay. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  const err = (key: string) =>
    fieldErrors[key] ? (
      <p className="hint text-red" id={`${key}-error`} role="alert">
        {fieldErrors[key]}
      </p>
    ) : null;

  return (
    <form onSubmit={submit} noValidate className="card p-5 sm:p-7">
      {error ? (
        <div
          className="mb-5 rounded-[10px] border border-[#f3cfcb] bg-red-soft px-4 py-3 text-sm text-red"
          role="alert"
        >
          {error}
        </div>
      ) : null}

      <div className="space-y-4">
        {mode !== "login" ? (
          <div className="field">
            <label className="label" htmlFor="name">
              Your name
            </label>
            <input
              id="name"
              className="input"
              autoComplete="name"
              value={values.name}
              onChange={(e) => set("name", e.target.value)}
              aria-invalid={Boolean(fieldErrors.name)}
              aria-describedby={fieldErrors.name ? "name-error" : undefined}
              required
            />
            {err("name")}
          </div>
        ) : null}

        {mode !== "invite" ? (
          <div className="field">
            <label className="label" htmlFor="email">
              Email address
            </label>
            <input
              id="email"
              type="email"
              className="input"
              autoComplete="email"
              value={values.email}
              onChange={(e) => set("email", e.target.value)}
              aria-invalid={Boolean(fieldErrors.email)}
              aria-describedby={fieldErrors.email ? "email-error" : undefined}
              required
            />
            {err("email")}
          </div>
        ) : null}

        <div className="field">
          <label className="label" htmlFor="password">
            Password
          </label>
          <input
            id="password"
            type="password"
            className="input"
            autoComplete={mode === "login" ? "current-password" : "new-password"}
            value={values.password}
            onChange={(e) => set("password", e.target.value)}
            aria-invalid={Boolean(fieldErrors.password)}
            aria-describedby="password-hint"
            required
          />
          <p className="hint" id="password-hint">
            {mode === "login"
              ? "Use the password you set when you registered or accepted an invitation."
              : "At least 10 characters, including a letter and a number."}
          </p>
          {err("password")}
        </div>
      </div>

      <button type="submit" className="btn btn-primary btn-lg mt-6 w-full" disabled={busy}>
        <Icon size={18} aria-hidden="true" />
        {busy ? "Working…" : copy.cta}
        {busy ? null : <ArrowRight size={17} aria-hidden="true" />}
      </button>

      <div className="mt-5 border-t border-line pt-4 text-sm text-muted">
        {mode === "login" ? (
          <>
            New to SignRelay?{" "}
            <Link href="/register" className="link-underline font-medium text-signal">
              Create a customer account
            </Link>
            <br />
            <span className="mt-1.5 inline-block">
              Support agent? You need an invitation link from your workspace administrator.
            </span>
          </>
        ) : mode === "register" ? (
          <>
            Already have an account?{" "}
            <Link href="/login" className="link-underline font-medium text-signal">
              Sign in
            </Link>
          </>
        ) : (
          <>
            Wrong link?{" "}
            <Link href="/login" className="link-underline font-medium text-signal">
              Sign in instead
            </Link>
          </>
        )}
      </div>
    </form>
  );
}
