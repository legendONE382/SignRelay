import { requireUser } from "@/lib/auth";
import { db } from "@/db";
import { outboundDeliveries } from "@/db/schema";
import { and, eq } from "drizzle-orm";
import { assertSameOrigin, handleRouteError, HttpError, ok } from "@/lib/http";
import { AUDIT_ACTIONS, recordAudit } from "@/lib/audit";

export const dynamic = "force-dynamic";

async function loadOwned(id: string, userId: string) {
  const rows = await db
    .select()
    .from(outboundDeliveries)
    .where(and(eq(outboundDeliveries.id, id), eq(outboundDeliveries.userId, userId)))
    .limit(1);
  const row = rows[0];
  if (!row) throw new HttpError("Delivery not found.", 404, "not_found");
  return row;
}

export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    assertSameOrigin(req);
    const session = await requireUser();
    const { id } = await ctx.params;
    const delivery = await loadOwned(id, session.user.id);

    await db
      .update(outboundDeliveries)
      .set({
        status: "opened_externally",
        openedExternallyAt: delivery.openedExternallyAt ?? new Date(),
        updatedAt: new Date(),
      })
      .where(eq(outboundDeliveries.id, id));

    await recordAudit({
      userId: session.user.id,
      action: "delivery.opened_externally",
      resourceType: "outbound_delivery",
      resourceId: id,
      metadata: { channel: delivery.channel },
    });

    return ok({
      deliveryId: id,
      status: "opened_externally",
      handoffUrl: delivery.handoffUrl,
      message:
        "Your email/WhatsApp application should now be open with the message prefilled. Press Send there to actually send it.",
    });
  } catch (error) {
    return handleRouteError(error);
  }
}