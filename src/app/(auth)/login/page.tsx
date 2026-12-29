import { redirect } from "next/navigation";
import { AuthForm } from "@/components/auth-form";
import { getSession } from "@/lib/auth";

export const dynamic = "force-dynamic";

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string }>;
}) {
  const session = await getSession();
  if (session) redirect(session.user.role === "customer" ? "/customer" : "/inbox");
  const { next } = await searchParams;

  return (
    <div>
      <p className="eyebrow text-signal">Welcome back</p>
      <h2 className="display mt-3 text-[clamp(1.9rem,5vw,2.5rem)] text-ink">Sign in to SignRelay</h2>
      <p className="mt-3 text-[15px] leading-relaxed text-muted">
        One sign-in for customers and support staff. Your role is read from your account on the
        server — it cannot be chosen in this form.
      </p>
      <div className="mt-7">
        <AuthForm mode="login" next={next} />
      </div>
    </div>
  );
}
