import Link from "next/link";
import { redirect } from "next/navigation";
import type { ReactNode } from "react";
import {
  Inbox,
  LayoutDashboard,
  UserRound,
  Clock,
  CheckCheck,
  Settings,
} from "lucide-react";
import { getSession } from "@/lib/auth";
import { getAgentStats, getDefaultOrganization, listInboxConversations } from "@/lib/data";
import { getModeInfo } from "@/lib/translate";
import { ModeFlag, Wordmark } from "@/components/brand";
import { InboxList } from "@/components/inbox-list";
import { InboxPanes } from "@/components/inbox-panes";
import { NotificationBell, UserMenu } from "@/components/user-menu";

export const dynamic = "force-dynamic";

const NAV = [
  { href: "/inbox", label: "Inbox", icon: Inbox },
  { href: "/inbox?view=mine", label: "Assigned to me", icon: UserRound },
  { href: "/inbox?view=open", label: "Waiting for response", icon: Clock },
  { href: "/inbox?view=resolved", label: "Resolved", icon: CheckCheck },
  { href: "/inbox/settings", label: "Settings", icon: Settings },
] as const;

const STATS: Array<{
  key: "open" | "waitingForAgent" | "waitingForCustomer" | "resolved" | "mine" | "unassigned";
  label: string;
}> = [
  { key: "open", label: "Total open" },
  { key: "waitingForAgent", label: "Waiting for agent" },
  { key: "waitingForCustomer", label: "Waiting for customer" },
  { key: "resolved", label: "Resolved" },
  { key: "mine", label: "Assigned to me" },
  { key: "unassigned", label: "Unassigned" },
];

export default async function DeskLayout({ children }: { children: ReactNode }) {
  const session = await getSession();
  if (!session) redirect("/login?next=/inbox");
  if (session.user.role === "customer") redirect("/customer");

  const organization = await getDefaultOrganization();
  if (!organization) {
    return (
      <div className="grid min-h-screen place-items-center bg-paper px-6 text-center">
        <div className="max-w-lg">
          <h1 className="display text-[clamp(1.8rem,4vw,2.6rem)] text-ink">
            No workspace configured
          </h1>
          <p className="mt-3 text-[15px] leading-relaxed text-muted">
            The database has no organization yet. Run{" "}
            <span className="mono text-ink">npm run db:seed</span> to create the demonstration
            workspace, its administrator and an agent account, then reload this page.
          </p>
          <Link href="/" className="btn btn-secondary mt-6">
            Back to SignRelay
          </Link>
        </div>
      </div>
    );
  }

  const items = await listInboxConversations(organization.id, {}, session.user.id).catch(() => []);
  const stats = await getAgentStats(organization.id, session.user.id).catch(() => ({
    open: 0,
    waitingForAgent: 0,
    waitingForCustomer: 0,
    resolved: 0,
    mine: 0,
    unassigned: 0,
    total: 0,
  }));
  const mode = getModeInfo();
  const hasDemo = items.some((row) => row.conversation.source === "seed");

  const list = (
    <>
      <div className="border-b border-line bg-paper-2 px-4 py-3.5">
        <div className="flex items-center justify-between gap-2">
          <h2 className="eyebrow text-muted">Overview</h2>
          <span className="mono text-[11px] text-muted">{stats.total} total</span>
        </div>
        <dl className="mt-2.5 grid grid-cols-2 gap-2">
          {STATS.slice(0, 4).map((stat) => (
            <div key={stat.key} className="rounded-[9px] border border-line bg-white px-2.5 py-2">
              <dt className="text-[11.5px] leading-tight text-muted">{stat.label}</dt>
              <dd className="mono mt-0.5 text-[19px] font-semibold leading-none text-ink">
                {stats[stat.key]}
              </dd>
            </div>
          ))}
        </dl>
        <div className="mt-2 flex gap-2">
          <div className="flex-1 rounded-[9px] border border-line bg-white px-2.5 py-1.5">
            <span className="mono text-[15px] font-semibold text-ink">{stats.mine}</span>
            <span className="ml-1.5 text-[11.5px] text-muted">Assigned to me</span>
          </div>
          <div className="flex-1 rounded-[9px] border border-line bg-white px-2.5 py-1.5">
            <span className="mono text-[15px] font-semibold text-ink">{stats.unassigned}</span>
            <span className="ml-1.5 text-[11.5px] text-muted">Unassigned</span>
          </div>
        </div>
      </div>
      <InboxList items={items} currentAgentId={session.user.id} />
    </>
  );

  return (
    <div className="flex min-h-screen bg-paper">
      <aside className="hidden w-[248px] shrink-0 flex-col justify-between border-r border-navy bg-navy px-4 py-5 text-white lg:flex">
        <div>
          <Link href="/" className="link-plain">
            <Wordmark size={28} dark />
          </Link>

          <nav aria-label="Support desk" className="mt-7">
            <ul className="space-y-1">
              {NAV.map((item) => (
                <li key={item.href}>
                  <Link
                    href={item.href}
                    className="flex items-center gap-2.5 rounded-[9px] px-3 py-2.5 text-[14.5px] text-white/75 transition-colors hover:bg-white/10 hover:text-white"
                  >
                    <item.icon size={16} aria-hidden="true" /> {item.label}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>

          <div className="mt-7 border-t border-white/15 pt-5">
            <h2 className="eyebrow text-white/50">{organization.name}</h2>
            <dl className="mt-3 space-y-2.5">
              {STATS.map((stat) => (
                <div key={stat.key} className="flex items-baseline justify-between gap-3">
                  <dt className="text-[13.5px] text-white/70">{stat.label}</dt>
                  <dd className="mono text-[16px] font-semibold text-white">{stats[stat.key]}</dd>
                </div>
              ))}
            </dl>
          </div>

          {hasDemo ? (
            <p className="mt-6 rounded-[9px] border border-white/15 bg-white/5 px-3 py-2.5 text-[12.5px] leading-snug text-white/70">
              Threads marked <span className="mono uppercase text-white/90">demo</span> are seeded
              sample data, not real customers.
            </p>
          ) : null}
        </div>

        <div className="space-y-3">
          <ModeFlag mode={mode.mode} label={mode.label} reason={mode.reason} compact />
          <p className="text-[12.5px] leading-snug text-white/60">
            Signed in as {session.user.name}
          </p>
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex items-center justify-between gap-3 border-b border-line bg-navy px-4 py-2.5 text-white lg:hidden">
          <Link href="/" className="link-plain">
            <Wordmark size={26} dark />
          </Link>
          <div className="flex items-center gap-1.5">
            <NotificationBell base="/inbox" />
            <UserMenu
              name={session.user.name}
              email={session.user.email}
              role={session.user.role}
              settingsHref="/customer/settings"
            />
          </div>
        </header>

        <div className="hidden items-center justify-between gap-4 border-b border-line bg-paper-2 px-5 py-2.5 lg:flex">
          <div className="flex flex-wrap items-center gap-3">
            <span className="eyebrow text-muted">{organization.name}</span>
            <ModeFlag mode={mode.mode} label={mode.label} reason={mode.reason} compact />
          </div>
          <div className="flex items-center gap-2">
            <NotificationBell base="/inbox" />
            <UserMenu
              name={session.user.name}
              email={session.user.email}
              role={session.user.role}
              settingsHref="/customer/settings"
            />
          </div>
        </div>

        <InboxPanes list={list}>{children}</InboxPanes>
      </div>
    </div>
  );
}
