import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import { ProfileForm } from "@/components/profile-form";
import { Notice } from "@/components/brand";

export const dynamic = "force-dynamic";

export const metadata = { title: "Settings & privacy" };

export default async function CustomerSettingsPage() {
  const session = await getSession();
  if (!session) redirect("/login?next=/customer/settings");

  return (
    <div className="max-w-2xl">
      <p className="eyebrow text-signal">Your account</p>
      <h1 className="display mt-3 text-[clamp(2rem,5vw,2.9rem)] text-ink">
        Settings &amp; privacy
      </h1>

      <section className="mt-8" aria-labelledby="profile-heading">
        <h2 id="profile-heading" className="text-[18px] font-semibold text-ink">
          Profile
        </h2>
        <p className="mt-1.5 text-[14.5px] leading-relaxed text-muted">
          These details are what a support agent sees when they reply. They are read from your
          account on the server, never taken from a message form.
        </p>
        <div className="mt-4">
          <ProfileForm initial={{ name: session.user.name, email: session.user.email }} />
        </div>
      </section>

      <section className="mt-10" aria-labelledby="privacy-heading">
        <h2 id="privacy-heading" className="text-[18px] font-semibold text-ink">
          How your recordings are handled
        </h2>
        <div className="mt-4 space-y-4">
          <Notice tone="muted" title="Two separate choices">
            <ul className="mt-1.5 list-disc space-y-1 pl-5">
              <li>
                <strong className="font-semibold">Processing consent</strong> — required before a
                recording can be sent to Sign-Speak&apos;s AI service to produce an English draft.
              </li>
              <li>
                <strong className="font-semibold">Video sharing</strong> — optional and off by
                default. Without it, the agent only ever receives your approved English text.
              </li>
            </ul>
          </Notice>
          <Notice tone="amber" title="Deleting a recording from SignRelay">
            Discarding a recording removes SignRelay&apos;s own copy. It does not delete copies or
            processing records retained by Sign-Speak, and SignRelay does not promise third-party
            deletion that the provider&apos;s API and terms do not support.
          </Notice>
          <Notice tone="muted" title="Notifications stay in-app">
            No email provider is configured for this deployment, so every notification is delivered
            inside SignRelay. Nothing is sent by email.
          </Notice>
        </div>
      </section>
    </div>
  );
}
