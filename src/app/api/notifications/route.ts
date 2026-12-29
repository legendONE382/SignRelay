import { handleRouteError, ok, readJson } from "@/lib/http";
import { requireUser } from "@/lib/auth";
import {
  listNotifications,
  markAllNotificationsRead,
  markNotificationRead,
  unreadNotificationCount,
} from "@/lib/data";

export const dynamic = "force-dynamic";

/**
 * In-app notifications.
 *
 * SignRelay does not pretend to send email: no provider is configured, so every
 * notification is delivered here and polled by the client. External email would
 * need a provider (Resend, SES, Postmark…) and is documented as not configured.
 */
export async function GET() {
  try {
    const session = await requireUser();
    const [items, unread] = await Promise.all([
      listNotifications(session.user.id, 40),
      unreadNotificationCount(session.user.id),
    ]);

    return ok({
      unread,
      notifications: items.map((n) => ({
        id: n.id,
        type: n.type,
        title: n.title,
        body: n.body,
        conversationId: n.conversationId,
        read: n.readAt !== null,
        createdAt: n.createdAt.toISOString(),
      })),
    });
  } catch (error) {
    return handleRouteError(error);
  }
}

export async function POST(req: Request) {
  try {
    const session = await requireUser();
    const body = await readJson<{ id?: unknown; all?: unknown }>(req);

    if (body.all === true) {
      await markAllNotificationsRead(session.user.id);
    } else if (typeof body.id === "string" && body.id) {
      await markNotificationRead(body.id, session.user.id);
    }

    return ok({ ok: true, unread: await unreadNotificationCount(session.user.id) });
  } catch (error) {
    return handleRouteError(error);
  }
}
