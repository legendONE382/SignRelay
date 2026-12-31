import { createHash } from "crypto";
import { v2 as cloudinary } from "cloudinary";
import { HttpError } from "@/lib/http";
import {
  CLOUDINARY_ALLOWED_FORMATS,
  MAX_VIDEO_BYTES,
  mimeForExtension,
} from "@/lib/video-limits";

/**
 * Cloudinary integration.
 *
 * Videos are uploaded straight from the browser to Cloudinary with a signature
 * minted here, then verified through Cloudinary's authenticated Admin API before
 * any message row is written to Neon. Only the asset reference and metadata ever
 * reach the database.
 *
 * Everything in this module runs on the server: the API secret is never part of
 * a response body and never reaches the client bundle.
 */

export const CLOUDINARY_FOLDER = "signrelay";
const PLAYBACK_TTL_SECONDS = 300;
const UPLOAD_MAX_AGE_MS = 24 * 60 * 60 * 1000;
const SAFE_ID = /^[A-Za-z0-9_-]{1,64}$/;

export type CloudinaryConfig = {
  cloudName: string;
  apiKey: string;
  apiSecret: string;
};

export function cloudinaryConfig(): CloudinaryConfig | null {
  const cloudName = process.env.CLOUDINARY_CLOUD_NAME?.trim();
  const apiKey = process.env.CLOUDINARY_API_KEY?.trim();
  const apiSecret = process.env.CLOUDINARY_API_SECRET?.trim();
  if (!cloudName || !apiKey || !apiSecret) return null;
  return { cloudName, apiKey, apiSecret };
}

export function cloudinaryConfigured(): boolean {
  return cloudinaryConfig() !== null;
}

function configureSdk(config: CloudinaryConfig): void {
  cloudinary.config({
    cloud_name: config.cloudName,
    api_key: config.apiKey,
    api_secret: config.apiSecret,
    secure: true,
  });
}

/** Server-controlled public id: one folder per conversation, one asset per message. */
export function cloudinaryPublicId(conversationId: string, messageId: string): string {
  if (!SAFE_ID.test(conversationId) || !SAFE_ID.test(messageId)) {
    throw new HttpError("The upload identifier is not valid.", 400, "invalid_id");
  }
  return `${CLOUDINARY_FOLDER}/${conversationId}/${messageId}`;
}

/**
 * Cloudinary's documented upload signature: SHA-1 of the alphabetically sorted
 * `key=value` pairs joined with `&`, followed by the API secret.
 *
 * Only the parameters this module explicitly puts in `params` are ever signed —
 * there is no pass-through of client-supplied parameters.
 */
export function signCloudinaryParams(
  params: Record<string, string | number | null | undefined>,
  apiSecret: string,
): string {
  const toSign = Object.entries(params)
    .filter(([, value]) => value !== undefined && value !== null && String(value) !== "")
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([key, value]) => `${key}=${String(value)}`)
    .join("&");
  return createHash("sha1").update(`${toSign}${apiSecret}`).digest("hex");
}

export type VideoUploadSignature = {
  cloudName: string;
  apiKey: string;
  uploadUrl: string;
  timestamp: number;
  signature: string;
  messageId: string;
  publicId: string;
  /** Exactly the parameters covered by `signature`. */
  params: Record<string, string>;
};

/**
 * Builds the signed direct-upload payload. The public id, message id and
 * ownership context are all generated here, never accepted from the browser.
 */
export function createVideoUploadSignature(input: {
  config: CloudinaryConfig;
  organizationId: string;
  conversationId: string;
  userId: string;
  messageId: string;
  now?: number;
}): VideoUploadSignature {
  const publicId = cloudinaryPublicId(input.conversationId, input.messageId);
  const timestamp = Math.floor((input.now ?? Date.now()) / 1000);
  const context = [
    `message_id=${input.messageId}`,
    `conversation_id=${input.conversationId}`,
    `organization_id=${input.organizationId}`,
    `user_id=${input.userId}`,
  ].join("|");

  const params: Record<string, string> = {
    public_id: publicId,
    timestamp: String(timestamp),
    type: "authenticated",
    overwrite: "false",
    context,
    allowed_formats: CLOUDINARY_ALLOWED_FORMATS.join(","),
  };

  return {
    cloudName: input.config.cloudName,
    apiKey: input.config.apiKey,
    uploadUrl: `https://api.cloudinary.com/v1_1/${encodeURIComponent(input.config.cloudName)}/video/upload`,
    timestamp,
    signature: signCloudinaryParams(params, input.config.apiSecret),
    messageId: input.messageId,
    publicId,
    params,
  };
}

export type CloudinaryAsset = {
  public_id?: string;
  type?: string;
  resource_type?: string;
  format?: string;
  bytes?: number;
  created_at?: string;
  context?: { custom?: Record<string, string> };
};

export type ExpectedOwnership = {
  publicId: string;
  conversationId: string;
  messageId: string;
  userId: string;
  organizationId: string;
};

/** True only when the asset's stored context names this exact upload. */
export function assetBelongsTo(asset: CloudinaryAsset, expected: ExpectedOwnership): boolean {
  const custom = asset.context?.custom ?? {};
  return (
    asset.public_id === expected.publicId &&
    custom.message_id === expected.messageId &&
    custom.conversation_id === expected.conversationId &&
    custom.user_id === expected.userId &&
    custom.organization_id === expected.organizationId
  );
}

/**
 * Verifies a Cloudinary asset through data returned by the Admin API. Never
 * trusts the browser's description of what it uploaded.
 */
export function verifyCloudinaryUpload(
  asset: CloudinaryAsset | null,
  expected: ExpectedOwnership,
): { format: string; bytes: number; mime: string } {
  if (!asset || typeof asset !== "object" || !asset.public_id) {
    throw new HttpError("The uploaded recording could not be found.", 404, "asset_not_found");
  }
  if (asset.public_id !== expected.publicId) {
    throw new HttpError(
      "The uploaded recording does not match this upload request.",
      400,
      "asset_mismatch",
    );
  }
  if (asset.resource_type !== "video") {
    throw new HttpError("The uploaded asset is not a video.", 400, "invalid_asset");
  }
  if (asset.type !== "authenticated") {
    throw new HttpError("The uploaded video is not stored privately.", 400, "invalid_asset_type");
  }

  const format = String(asset.format ?? "").toLowerCase();
  const mime = mimeForExtension(format);
  if (!CLOUDINARY_ALLOWED_FORMATS.includes(format) || !mime) {
    throw new HttpError(
      `Unsupported video format (${format || "unknown"}). Use MP4, WebM or QuickTime (.mov).`,
      415,
      "unsupported_media",
    );
  }

  const bytes = Number(asset.bytes ?? 0);
  if (!Number.isFinite(bytes) || bytes <= 0) {
    throw new HttpError("The uploaded video is empty.", 400, "empty_file");
  }
  if (bytes > MAX_VIDEO_BYTES) {
    throw new HttpError(
      "That recording is larger than 200 MB. Please record a shorter clip.",
      413,
      "too_large",
    );
  }

  if (!assetBelongsTo(asset, expected)) {
    throw new HttpError(
      "The uploaded recording does not belong to this request.",
      403,
      "ownership_mismatch",
    );
  }

  const createdAt = asset.created_at ? Date.parse(asset.created_at) : Number.NaN;
  if (Number.isFinite(createdAt) && Date.now() - createdAt > UPLOAD_MAX_AGE_MS) {
    throw new HttpError("This upload has expired. Please upload the recording again.", 410, "upload_expired");
  }

  return { format, bytes, mime };
}

/* --------------------------------------------------- authenticated Admin API */

function adminAuthorization(config: CloudinaryConfig): string {
  return `Basic ${Buffer.from(`${config.apiKey}:${config.apiSecret}`).toString("base64")}`;
}

function encodePublicId(publicId: string): string {
  return publicId.split("/").map((segment) => encodeURIComponent(segment)).join("/");
}

function adminUrl(config: CloudinaryConfig, suffix = ""): string {
  const base = `https://api.cloudinary.com/v1_1/${encodeURIComponent(config.cloudName)}/resources/video/authenticated`;
  return suffix ? `${base}/${suffix}` : base;
}

export async function fetchCloudinaryAsset(
  config: CloudinaryConfig,
  publicId: string,
  fetchImpl: typeof fetch = fetch,
): Promise<CloudinaryAsset> {
  let res: Response;
  try {
    res = await fetchImpl(adminUrl(config, encodePublicId(publicId)), {
      headers: { Authorization: adminAuthorization(config) },
      cache: "no-store",
    });
  } catch {
    throw new HttpError("Could not reach Cloudinary to verify the upload.", 502, "storage_unavailable");
  }

  if (res.status === 404) {
    throw new HttpError("The uploaded recording could not be found.", 404, "asset_not_found");
  }
  if (!res.ok) {
    throw new HttpError(
      `Cloudinary could not verify the upload (${res.status}).`,
      502,
      "storage_error",
    );
  }

  const data = (await res.json().catch(() => null)) as CloudinaryAsset | null;
  if (!data || typeof data !== "object") {
    throw new HttpError("Cloudinary returned an unreadable response.", 502, "storage_error");
  }
  return data;
}

export async function deleteCloudinaryAsset(
  config: CloudinaryConfig,
  publicId: string,
  fetchImpl: typeof fetch = fetch,
): Promise<void> {
  const query = new URLSearchParams();
  query.append("public_ids[]", publicId);
  const url = `${adminUrl(config)}?${query.toString()}`;
  const res = await fetchImpl(url, {
    method: "DELETE",
    headers: { Authorization: adminAuthorization(config) },
    cache: "no-store",
  });
  if (!res.ok && res.status !== 404) {
    throw new Error(`Cloudinary delete failed (${res.status}).`);
  }
}

export async function listCloudinaryAssets(
  config: CloudinaryConfig,
  options: {
    prefix?: string;
    maxResults?: number;
    nextCursor?: string;
    sortBy?: "public_id" | "created_at" | "uploaded_at";
    direction?: "asc" | "desc";
    fetchImpl?: typeof fetch;
  } = {},
): Promise<{ resources: CloudinaryAsset[]; nextCursor: string | null }> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const query = new URLSearchParams({ max_results: String(options.maxResults ?? 100) });
  if (options.prefix) query.set("prefix", options.prefix);
  if (options.nextCursor) query.set("next_cursor", options.nextCursor);
  if (options.sortBy) query.set("sort_by", options.sortBy);
  if (options.direction) query.set("direction", options.direction);

  const res = await fetchImpl(`${adminUrl(config)}?${query.toString()}`, {
    headers: { Authorization: adminAuthorization(config) },
    cache: "no-store",
  });
  if (!res.ok) {
    throw new HttpError(`Cloudinary could not list uploads (${res.status}).`, 502, "storage_error");
  }
  const data = (await res.json().catch(() => null)) as
    | { resources?: CloudinaryAsset[]; next_cursor?: string | null }
    | null;
  return {
    resources: data?.resources ?? [],
    nextCursor: data?.next_cursor ?? null,
  };
}

/**
 * Short-lived private playback/download URL for an authenticated video asset.
 * There is no permanent public `secure_url` for customer recordings.
 */
export function cloudinaryPrivateDownloadUrl(
  config: CloudinaryConfig,
  publicId: string,
  format: string,
  ttlSeconds = PLAYBACK_TTL_SECONDS,
): string {
  configureSdk(config);
  const expiresAt = Math.floor(Date.now() / 1000) + Math.max(60, Math.floor(ttlSeconds));
  return cloudinary.utils.private_download_url(publicId, format, {
    resource_type: "video",
    type: "authenticated",
    expires_at: expiresAt,
    attachment: false,
  });
}

/** Server-side upload, used by the storage abstraction for non-browser writes. */
export async function uploadVideoBuffer(
  config: CloudinaryConfig,
  publicId: string,
  bytes: Buffer,
): Promise<void> {
  configureSdk(config);
  await new Promise<void>((resolve, reject) => {
    const stream = cloudinary.uploader.upload_stream(
      {
        resource_type: "video",
        type: "authenticated",
        public_id: publicId,
        overwrite: false,
      },
      (error, result) => {
        if (error) {
          reject(new Error(error.message ?? "Cloudinary upload failed."));
          return;
        }
        if (!result) {
          reject(new Error("Cloudinary upload returned no asset."));
          return;
        }
        resolve();
      },
    );
    stream.end(bytes);
  });
}
