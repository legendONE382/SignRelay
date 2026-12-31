import { inArray } from "drizzle-orm";
import { db } from "@/db";
import { messages } from "@/db/schema";
import {
  CLOUDINARY_FOLDER,
  cloudinaryConfig,
  deleteCloudinaryAsset,
  listCloudinaryAssets,
} from "@/lib/cloudinary";
import { CLOUDINARY_ALLOWED_FORMATS } from "@/lib/video-limits";
import { handleRouteError, HttpError, ok } from "@/lib/http";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const ABANDONED_AFTER_MS = 24 * 60 * 60 * 1000;

/**
 * Best-effort cleanup for uploads that never reached finalization (tab closed,
 * network lost, verification refused). An asset is removed only when it is
 * older than a day AND no message references it.
 *
 * Protected by CRON_SECRET so it cannot be triggered by anonymous traffic.
 */
export async function GET(req: Request) {
  try {
    const secret = process.env.CRON_SECRET;
    if (!secret) throw new HttpError("Cleanup is not configured.", 503, "not_configured");
    const authorization = req.headers.get("authorization") ?? "";
    if (authorization !== `Bearer ${secret}`) {
      throw new HttpError("Not authorized.", 401, "unauthenticated");
    }

    const config = cloudinaryConfig();
    if (!config) {
      throw new HttpError(
        "Cloudinary video storage is not configured for this deployment.",
        503,
        "cloudinary_not_configured",
      );
    }

    const { resources, nextCursor } = await listCloudinaryAssets(config, {
      prefix: `${CLOUDINARY_FOLDER}/`,
      maxResults: 100,
      // Oldest first so each run drains the abandoned backlog.
      sortBy: "created_at",
      direction: "asc",
    });

    const cutoff = Date.now() - ABANDONED_AFTER_MS;
    let deleted = 0;

    for (const asset of resources) {
      const publicId = asset.public_id ?? "";
      if (!publicId.startsWith(`${CLOUDINARY_FOLDER}/`)) continue;
      const createdAt = asset.created_at ? Date.parse(asset.created_at) : Number.NaN;
      if (!Number.isFinite(createdAt) || createdAt > cutoff) continue;

      const reference = `cloudinary:${publicId}.${String(asset.format ?? "").toLowerCase()}`;
      const candidates = [
        reference,
        ...CLOUDINARY_ALLOWED_FORMATS.map((format) => `cloudinary:${publicId}.${format}`),
      ];
      const rows = await db
        .select({ id: messages.id })
        .from(messages)
        .where(inArray(messages.originalVideoReference, candidates))
        .limit(1);
      if (rows[0]) continue;

      await deleteCloudinaryAsset(config, publicId).catch(() => undefined);
      deleted += 1;
    }

    return ok({ scanned: resources.length, deleted, nextCursor });
  } catch (error) {
    return handleRouteError(error);
  }
}
