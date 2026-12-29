import { redirect } from "next/navigation";
import { AuthForm } from "@/components/auth-form";
import { getSession } from "@/lib/auth";

export const dynamic = "force-dynamic";

export default async function InvitePage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const session = await getSession();
  if (session) redirect("/inbox");
  const { token } = await params;

  return (
    <div>
      <p className="eyebrow text-signal">Workspace invitation</p>
      <h2 className="display mt-3 text-[clamp(1.9rem,5vw,2.5rem)] text-ink">
        Join the support desk
      </h2>
      <p className="mt-3 text-[15px] leading-relaxed text-muted">
        This single-use link was issued by a workspace administrator. It expires 72 hours after it
        was created.
      </p>
      <div className="mt-7">
        <AuthForm mode="invite" token={token} />
      </div>
    </div>
  );
}
