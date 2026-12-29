"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowRight, Lock } from "lucide-react";
import { ISSUE_LABELS } from "@/lib/labels";
import type { IssueCategory } from "@/db/schema";

type Errors = Partial<
  Record<"subject" | "issueCategory" | "preferredContact" | "orderReference", string>
>;

const PREFERENCES = [
  { value: "video", label: "I will sign my messages", hint: "Record an ASL video for each update." },
  { value: "text", label: "I will type my messages", hint: "Use the text alternative throughout." },
  { value: "either", label: "Either is fine", hint: "Choose per message." },
] as const;

export function NewRequestForm({
  identity,
}: {
  identity: { name: string; email: string };
}) {
  const router = useRouter();
  const [values, setValues] = useState({
    subject: "",
    issueCategory: "" as IssueCategory | "",
    orderReference: "",
    description: "",
    preferredContact: "video" as "video" | "text" | "either",
  });
  const [errors, setErrors] = useState<Errors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  function set<K extends keyof typeof values>(key: K, value: string) {
    setValues((v) => ({ ...v, [key]: value }));
    if (errors[key as keyof Errors]) setErrors((e) => ({ ...e, [key]: undefined }));
  }

  function validate(): Errors {
    const next: Errors = {};
    if (values.subject.trim().length < 4 || values.subject.trim().length > 160) {
      next.subject = "Add a short summary of at least 4 characters.";
    }
    if (!values.issueCategory) next.issueCategory = "Choose the category that best matches your problem.";
    if (values.orderReference.trim().length > 60) {
      next.orderReference = "Order reference must be 60 characters or fewer.";
    }
    return next;
  }

  async function onSubmit(event: React.FormEvent) {
    event.preventDefault();
    setFormError(null);
    const found = validate();
    setErrors(found);
    if (Object.keys(found).length > 0) {
      document.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
      return;
    }

    setBusy(true);
    try {
      const res = await fetch("/api/conversations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          subject: values.subject.trim(),
          issueCategory: values.issueCategory,
          orderReference: values.orderReference.trim(),
          description: values.description.trim(),
          preferredContact: values.preferredContact,
        }),
      });
      const data = (await res.json()) as { error?: string; id?: string };
      if (!res.ok || !data.id) {
        setFormError(data.error ?? "We could not create your request. Please try again.");
        return;
      }
      router.push(`/customer/conversations/${data.id}`);
      router.refresh();
    } catch {
      setFormError("We could not reach SignRelay. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  const err = (key: keyof Errors) =>
    errors[key] ? (
      <p className="hint text-red" id={`${key}-error`} role="alert">
        {errors[key]}
      </p>
    ) : null;

  return (
    <form onSubmit={onSubmit} noValidate className="card p-5 sm:p-7">
      {formError ? (
        <div
          className="mb-6 rounded-[10px] border border-[#f3cfcb] bg-red-soft px-4 py-3 text-sm text-red"
          role="alert"
        >
          {formError}
        </div>
      ) : null}

      <fieldset className="mb-6 rounded-card border border-line bg-paper-2 p-4">
        <legend className="px-1.5 text-[13px] font-semibold text-ink">Who the agent will reply to</legend>
        <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-sm">
          <span>
            <span className="eyebrow text-muted">Name </span>
            <span className="font-medium text-ink">{identity.name}</span>
          </span>
          <span className="min-w-0">
            <span className="eyebrow text-muted">Email </span>
            <span className="font-medium text-ink">{identity.email}</span>
          </span>
          <LinklessSettingsNote />
        </div>
        <p className="hint mt-2">
          Taken from your account on the server, so it cannot be changed from this form.{" "}
          <a href="/customer/settings" className="link-underline text-signal">
            Update it in settings
          </a>
          .
        </p>
      </fieldset>

      <div className="grid gap-5 sm:grid-cols-2">
        <div className="field sm:col-span-2">
          <label className="label" htmlFor="subject">
            Short summary
          </label>
          <input
            id="subject"
            name="subject"
            className="input"
            maxLength={160}
            placeholder="e.g. Brown shoe received instead of black"
            value={values.subject}
            onChange={(e) => set("subject", e.target.value)}
            aria-invalid={Boolean(errors.subject)}
            aria-describedby={errors.subject ? "subject-error" : "subject-hint"}
            required
          />
          {errors.subject ? (
            err("subject")
          ) : (
            <p className="hint" id="subject-hint">
              One line the agent will see first in their inbox.
            </p>
          )}
        </div>

        <div className="field">
          <label className="label" htmlFor="issueCategory">
            Issue type
          </label>
          <select
            id="issueCategory"
            name="issueCategory"
            className="select"
            value={values.issueCategory}
            onChange={(e) => set("issueCategory", e.target.value)}
            aria-invalid={Boolean(errors.issueCategory)}
            aria-describedby={errors.issueCategory ? "issueCategory-error" : undefined}
            required
          >
            <option value="">Choose a category…</option>
            {(Object.keys(ISSUE_LABELS) as IssueCategory[]).map((key) => (
              <option key={key} value={key}>
                {ISSUE_LABELS[key]}
              </option>
            ))}
          </select>
          {err("issueCategory")}
        </div>

        <div className="field">
          <label className="label" htmlFor="orderReference">
            Order reference <span className="font-normal text-muted">(optional)</span>
          </label>
          <input
            id="orderReference"
            name="orderReference"
            className="input"
            placeholder="e.g. SR-48219"
            value={values.orderReference}
            onChange={(e) => set("orderReference", e.target.value)}
            aria-invalid={Boolean(errors.orderReference)}
            aria-describedby="order-hint"
          />
          {errors.orderReference ? (
            err("orderReference")
          ) : (
            <p className="hint" id="order-hint">
              Found in your confirmation email. Leave blank if you do not have it.
            </p>
          )}
        </div>

        <div className="field sm:col-span-2">
          <label className="label" htmlFor="description">
            Anything else? <span className="font-normal text-muted">(optional)</span>
          </label>
          <textarea
            id="description"
            name="description"
            className="textarea"
            rows={3}
            maxLength={2000}
            placeholder="Add order details, addresses, or what you would like to happen."
            value={values.description}
            onChange={(e) => set("description", e.target.value)}
            aria-describedby="description-hint"
          />
          <p className="hint" id="description-hint">
            You can also explain everything in your signed video on the next step.
          </p>
        </div>

        <fieldset className="sm:col-span-2">
          <legend className="label">Preferred way of continuing the conversation</legend>
          <div className="grid gap-2.5 sm:grid-cols-3">
            {PREFERENCES.map((option) => (
              <label
                key={option.value}
                className={`cursor-pointer rounded-[10px] border p-3.5 transition-colors ${
                  values.preferredContact === option.value
                    ? "border-signal bg-signal-soft"
                    : "border-line bg-white hover:border-navy"
                }`}
              >
                <input
                  type="radio"
                  name="preferredContact"
                  value={option.value}
                  checked={values.preferredContact === option.value}
                  onChange={(e) => set("preferredContact", e.target.value)}
                  className="sr-only"
                />
                <span className="block text-[14.5px] font-semibold text-ink">{option.label}</span>
                <span className="mt-1 block text-[13px] leading-snug text-muted">{option.hint}</span>
              </label>
            ))}
          </div>
        </fieldset>
      </div>

      <div className="mt-7 flex flex-wrap items-center gap-4 border-t border-line pt-6">
        <button type="submit" className="btn btn-primary btn-lg" disabled={busy}>
          {busy ? "Creating your request…" : "Continue to recording"}
          {busy ? null : <ArrowRight size={18} aria-hidden="true" />}
        </button>
        <p className="flex items-center gap-1.5 text-[13.5px] text-muted">
          <Lock size={14} aria-hidden="true" /> Step 2 records your ASL message, step 3 reviews it.
        </p>
      </div>
    </form>
  );
}

function LinklessSettingsNote() {
  return null;
}
