import { requireUser } from "@/lib/auth";
import { db } from "@/db";
import { outboundDeliveries } from "@/db/schema";
import { and, eq } from "drizzle-orm";
import { assertSameOrigin, handleRouteError, HttpError, ok, readJson } from "@/lib/http";
import { AUDIT_ACTIONS, recordAudit } from "@/lib/audit";

export const dynamic = "force-dynamic";

export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    assertSameOrigin(req);
    const session = await requireUser();
    const { id } = await ctx.params;
    const rows = await db
      .select()
      .from(outboundDeliveries)
      .where(and(eq(outboundDeliveries.id, id), eq(outboundDeliveries.userId, session.user.id)))
      .limit(1);
    const delivery = rows[0];
    if (!delivery) throw new HttpError("Delivery not found.", 404, "not_found");

    const body = await readJson<{ confirmed?: unknown }>(req).catch(() => ({}) as { confirmed?: unknown });
    const confirmed = body?.confirmed === true || body?.confirmed === "true";

    await db
      .update(outboundDeliveries)
      .set({
        status: confirmed ? "confirmed_sent" : delivery.status,
        confirmedSentAt: confirmed ? new Date() : delivery.confirmedSentAt,
        updatedAt: new Date(),
      })
      .where(eq(outboundDeliveries.id, id));

    await recordAudit({
      userId: session.user.id,
      action: "delivery.confirmed_sent",
      resourceType: "outbound_delivery",
      resourceId: id,
      metadata: { confirmed, channel: delivery.channel },
    });

    return ok({
      deliveryId: id,
      status: confirmed ? "confirmed_sent" : delivery.status,
      message: confirmed
        ? "Marked as sent by you. SignRelay recorded your confirmation — it did not send the message itself."
        : "Left as opened (not confirmed sent).",
    });
  } catch (error) {
    return handleRouteError(error);
  }
}