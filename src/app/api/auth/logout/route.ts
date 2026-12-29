import { destroySession, getSession } from "@/lib/auth";
import { cookies } from "next/headers";
import { handleRouteError, ok } from "@/lib/http";
import { AUDIT_ACTIONS, recordAudit } from "@/lib/audit";
import { SESSION_COOKIE } from "@/lib/auth";

export const dynamic = "force-dynamic";

export async function POST() {
  try {
    const session = await getSession();
    const store = await cookies();
    const token = store.get(SESSION_COOKIE)?.value;

    if (session && token) {
      await destroySession(token);
      await recordAudit({
        userId: session.user.id,
        action: AUDIT_ACTIONS.USER_LOGOUT,
        resourceType: "session",
        resourceId: session.sessionId,
      });
    }

    const secure = (process.env.NEXT_PUBLIC_APP_URL ?? "").startsWith("https://");
    store.set(SESSION_COOKIE, "", { httpOnly: true, sameSite: "lax", secure, path: "/", maxAge: 0 });
    store.set("sr_csrf", "", { httpOnly: false, sameSite: "lax", secure, path: "/", maxAge: 0 });

    return ok({ ok: true });
  } catch (error) {
    return handleRouteError(error);
  }
}
