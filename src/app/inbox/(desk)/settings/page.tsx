import { notFound } from "next/navigation";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { invitations } from "@/db/schema";
import { getSession, requireMembership } from "@/lib/auth";
import { getDefaultOrganization } from "@/lib/data";
import { InviteForm } from "@/components/invite-form";
import { ModeFlag, Notice } from "@/components/brand";
import { getModeInfo } from "@/lib/translate";
import { storageBackend } from "@/lib/storage";
import { and, isNull, gt } from "drizzle-orm";

export const dynamic = "force-dynamic";

export const metadata = { title: "Workspace settings" };

export default async function WorkspaceSettingsPage() {
  const session = await getSession();
  if (!session) notFound();

  const organization = await getDefaultOrganization();
  if (!organization) notFound();

  let canManage = false;
  try {
    const { membership } = await requireMembership(organization.id, ["owner", "admin"]);
    canManage = membership.role === "owner" || membership.role === "admin";
  } catch {
    canManage = false;
  }

  const pending = canManage
    ? await db
        .select()
        .from(invitations)
        .where(
          and(
            eq(invitations.organizationId, organization.id),
            isNull(invitations.acceptedAt),
            isNull(invitations.revokedAt),
            gt(invitations.expiresAt, new Date()),
          ),
        )
        .orderBy(invitations.createdAt)
    : [];

  const mode = getModeInfo();

  return (
    <div className="mx-auto max-w-3xl px-5 py-6">
      <p className="eyebrow text-signal">Workspace</p>
      <h1 className="display mt-3 text-[clamp(1.9rem,4vw,2.5rem)] text-ink">
        {organization.name}
      </h1>

      <dl className="mt-6 grid gap-3 sm:grid-cols-3">
        <div className="card-flat px-4 py-3">
          <dt className="eyebrow text-muted">Slug</dt>
          <dd className="mono mt-1 text-[14px] text-ink">{organization.slug}</dd>
        </div>
        <div className="card-flat px-4 py-3">
          <dt className="eyebrow text-muted">Signed in as</dt>
          <dd className="mt-1 text-[14px] capitalize text-ink">{session.user.role}</dd>
        </div>
        <div className="card-flat px-4 py-3">
          <dt className="eyebrow text-muted">Video storage</dt>
          <dd className="mono mt-1 text-[14px] text-ink">{storageBackend()}</dd>
        </div>
      </dl>

      <div className="mt-5 flex flex-wrap items-center gap-3">
        <ModeFlag mode={mode.mode} label={mode.label} reason={mode.reason} />
        <span className="text-[13.5px] text-muted">{mode.reason}</span>
      </div>

      <div className="mt-8">
        {!canManage ? (
          <div className="mb-6">
            <Notice tone="muted" title="Read-only access">
              Your account can view this workspace but cannot manage invitations. Ask an
              administrator to add people to the desk.
            </Notice>
          </div>
        ) : null}

        {canManage ? (
          <InviteForm
            initial={pending.map((i) => ({
              id: i.id,
              email: i.email,
              role: i.role,
              expiresAt: i.expiresAt.toISOString(),
              createdAt: i.createdAt.toISOString(),
            }))}
            canInviteAdmin={session.user.role === "admin"}
          />
        ) : (
          <Notice tone="muted" title="Staff provisioning">
            Support agents are added by an administrator using a single-use invitation link.
            Self-registration only ever creates customer accounts.
          </Notice>
        )}
      </div>

      <div className="mt-8">
        <Notice tone="muted" title="Notifications are in-app only">
          No email provider is configured for this deployment, so replies, translation updates
          and status changes appear in the bell in the header rather than by email.
        </Notice>
      </div>
    </div>
  );
}
