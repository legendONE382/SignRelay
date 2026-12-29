import { getSession } from "@/lib/auth";
import { listMembershipsForUser, unreadNotificationCount } from "@/lib/data";
import { ok } from "@/lib/http";

export const dynamic = "force-dynamic";

/** Current identity, workspace memberships and unread badge count. */
export async function GET() {
  const session = await getSession();
  if (!session) return ok({ user: null, memberships: [], unread: 0 });

  const memberships = await listMembershipsForUser(session.user.id);
  const unread = await unreadNotificationCount(session.user.id);

  return ok({
    user: session.user,
    csrfToken: session.csrfToken,
    memberships: memberships.map((row) => ({
      organizationId: row.organization.id,
      organizationName: row.organization.name,
      organizationSlug: row.organization.slug,
      role: row.membership.role,
    })),
    unread,
  });
}
