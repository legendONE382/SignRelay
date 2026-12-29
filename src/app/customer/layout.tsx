import Link from "next/link";
import { redirect } from "next/navigation";
import type { ReactNode } from "react";
import { ModeFlag, Wordmark } from "@/components/brand";
import { NotificationBell, UserMenu } from "@/components/user-menu";
import { getSession } from "@/lib/auth";
import { getModeInfo } from "@/lib/translate";

export const dynamic = "force-dynamic";

export const metadata = { title: "Your support requests" };

export default async function CustomerLayout({ children }: { children: ReactNode }) {
  const session = await getSession();
  if (!session) redirect("/login?next=/customer");

  const mode = getModeInfo();

  return (
    <div className="min-h-screen bg-paper">
      <header className="sticky top-0 z-40 border-b border-line bg-paper">
        <div className="mx-auto flex max-w-[960px] items-center justify-between gap-4 px-5 py-3 sm:px-8">
          <Link href="/customer" className="link-plain" aria-label="SignRelay — my requests">
            <Wordmark size={28} />
          </Link>
          <nav aria-label="Customer" className="flex items-center gap-1.5 sm:gap-2.5">
            <Link href="/customer" className="btn btn-ghost btn-sm hidden sm:inline-flex">
              My requests
            </Link>
            <Link href="/customer/new" className="btn btn-primary btn-sm">
              New request
            </Link>
            <NotificationBell base="/customer/conversations" />
            <UserMenu
              name={session.user.name}
              email={session.user.email}
              role={session.user.role}
              settingsHref="/customer/settings"
            />
          </nav>
        </div>
        <div className="border-t border-line bg-paper-2">
          <div className="mx-auto flex max-w-[960px] flex-wrap items-center gap-x-3 gap-y-1.5 px-5 py-2 sm:px-8">
            <ModeFlag mode={mode.mode} label={mode.label} reason={mode.reason} compact />
            <span className="text-[12.5px] text-muted">{mode.reason}</span>
          </div>
        </div>
      </header>

      <main id="main" className="mx-auto max-w-[960px] px-5 py-8 sm:px-8 sm:py-10">
        {children}
      </main>

      <footer className="mx-auto max-w-[960px] px-5 pb-10 sm:px-8">
        <div className="border-t border-line pt-5 text-[12.5px] leading-relaxed text-muted">
          SignRelay supports American Sign Language through Sign-Speak IRIS&nbsp;5. Recordings are
          processed by Sign-Speak&apos;s AI service and are never sent to a business before you
          approve the English text.
        </div>
      </footer>
    </div>
  );
}
