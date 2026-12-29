import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import { NewRequestForm } from "@/components/new-request-form";

export const dynamic = "force-dynamic";

export const metadata = { title: "Start a support request" };

export default async function NewRequestPage() {
  const session = await getSession();
  if (!session) redirect("/login?next=/customer/new");

  return (
    <div>
      <p className="eyebrow text-signal">Step 1 of 3 · Tell us what happened</p>
      <h1 className="display mt-3 text-[clamp(2rem,5vw,2.9rem)] text-ink">
        Start a support request
      </h1>
      <p className="mt-3 max-w-[60ch] text-[15.5px] leading-relaxed text-muted">
        Your name and email come from your account, so the agent always sees who they are replying
        to. Next you record your message in ASL — nothing is sent until you approve the English
        text.
      </p>
      <div className="mt-8">
        <NewRequestForm
          identity={{ name: session.user.name, email: session.user.email }}
        />
      </div>
    </div>
  );
}
