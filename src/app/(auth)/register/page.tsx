import { redirect } from "next/navigation";
import { AuthForm } from "@/components/auth-form";
import { getSession } from "@/lib/auth";

export const dynamic = "force-dynamic";

export default async function RegisterPage() {
  const session = await getSession();
  if (session) redirect(session.user.role === "customer" ? "/customer" : "/inbox");

  return (
    <div>
      <p className="eyebrow text-signal">Customers</p>
      <h2 className="display mt-3 text-[clamp(1.9rem,5vw,2.5rem)] text-ink">
        Create your account
      </h2>
      <p className="mt-3 text-[15px] leading-relaxed text-muted">
        This creates a <strong className="font-semibold text-ink">customer</strong> account. Support
        agents and workspace administrators cannot register here — they are invited by an
        administrator.
      </p>
      <div className="mt-7">
        <AuthForm mode="register" />
      </div>
    </div>
  );
}
