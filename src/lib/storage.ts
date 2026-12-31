import { createHash, createHmac } from "crypto";
import { mkdir, readFile, rm, writeFile } from "fs/promises";
import path from "path";
import {
  CLOUDINARY_FOLDER,
  cloudinaryConfig,
  cloudinaryPrivateDownloadUrl,
  deleteCloudinaryAsset,
  uploadVideoBuffer,
} from "@/lib/cloudinary";
import {
  ALLOWED_VIDEO_MIMES,
  MAX_VIDEO_BYTES,
  extensionForMime,
} from "@/lib/video-limits";

/**
 * Private video storage abstraction.
 *
 * Video bytes never go into Neon — only this reference string is stored in
 * `messages.original_video_reference`. Three backends:
 *
 *   cloudinary — direct browser-to-Cloudinary uploads of `type: authenticated`
 *                assets. Playback and server-side processing use a short-lived
 *                `private_download_url` (302), never a permanent public link.
 *                Preferred whenever CLOUDINARY_* credentials are configured.
 *
 *   local      — `private/uploads/…` on the app server. Default for development.
 *                Served through /api/videos/[id], which re-checks identity and
 *                consent on every request.
 *
 *   s3         — any S3-compatible endpoint (S3, R2, MinIO, Backblaze) configured
 *                with S3_* variables. Objects are private; playback issues a
 *                short-lived presigned GET URL (302), never a permanent public link.
 *
 * There is no public bucket path anywhere in this module.
 */

const LOCAL_ROOT = path.join(process.cwd(), "private", "uploads");

export { ALLOWED_VIDEO_MIMES, MAX_VIDEO_BYTES, extensionForMime };

export type StorageBackend = "cloudinary" | "s3" | "local";

export function storageBackend(): StorageBackend {
  if (cloudinaryConfig()) return "cloudinary";
  return process.env.S3_BUCKET && process.env.S3_ENDPOINT ? "s3" : "local";
}

export function isVercelWithoutStorage(): boolean {
  return Boolean(process.env.VERCEL) && storageBackend() === "local";
}

export function videoReferenceFor(
  conversationId: string,
  messageId: string,
  mime: string,
): string | null {
  const ext = extensionForMime(mime);
  if (!ext) return null;
  const key = `${conversationId}/${messageId}.${ext}`;
  switch (storageBackend()) {
    case "cloudinary":
      return `cloudinary:${CLOUDINARY_FOLDER}/${key}`;
    case "s3":
      return `s3:${key}`;
    default:
      return `local:${key}`;
  }
}

/**
 * Splits a Cloudinary reference (`cloudinary:signrelay/<conv>/<msg>.mp4`) into
 * the asset's public id and delivery format.
 */
export function cloudinaryReferenceParts(
  reference: string,
): { publicId: string; format: string } | null {
  if (!reference.startsWith("cloudinary:")) return null;
  const key = referenceKey(reference);
  const dot = key.lastIndexOf(".");
  if (dot <= 0 || dot === key.length - 1) return null;
  return { publicId: key.slice(0, dot), format: key.slice(dot + 1).toLowerCase() };
}

function localPath(reference: string): string {
  const key = reference.startsWith("local:") ? reference.slice(6) : reference;
  const resolved = path.resolve(LOCAL_ROOT, key);
  if (resolved !== LOCAL_ROOT && !resolved.startsWith(LOCAL_ROOT + path.sep)) {
    throw new Error("Invalid storage path");
  }
  return resolved;
}

export function referenceKey(reference: string): string {
  return reference.includes(":") ? reference.slice(reference.indexOf(":") + 1) : reference;
}

const STORAGE_SETUP_ERROR =
  "Video storage is not configured for this deployment. Set CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY and CLOUDINARY_API_SECRET, or S3_ENDPOINT, S3_BUCKET, S3_ACCESS_KEY_ID and S3_SECRET_ACCESS_KEY.";

export async function saveVideo(reference: string, bytes: Buffer): Promise<void> {
  if (isVercelWithoutStorage()) {
    throw new Error(STORAGE_SETUP_ERROR);
  }
  if (reference.startsWith("cloudinary:")) {
    const parts = cloudinaryReferenceParts(reference);
    const config = cloudinaryConfig();
    if (!parts || !config) throw new Error(STORAGE_SETUP_ERROR);
    await uploadVideoBuffer(config, parts.publicId, bytes);
    return;
  }
  if (reference.startsWith("s3:")) {
    await s3Put(referenceKey(reference), bytes, contentTypeForReference(reference));
    return;
  }
  const target = localPath(reference);
  await mkdir(path.dirname(target), { recursive: true });
  await writeFile(target, bytes);
}

export async function readVideo(reference: string): Promise<Buffer> {
  if (isVercelWithoutStorage()) {
    throw new Error(STORAGE_SETUP_ERROR);
  }
  if (reference.startsWith("cloudinary:")) {
    const url = signedPlaybackUrl(reference, 300);
    if (!url) throw new Error(STORAGE_SETUP_ERROR);
    const res = await fetch(url, { cache: "no-store" });
    if (!res.ok) throw new Error(`Video read failed (${res.status}).`);
    return Buffer.from(await res.arrayBuffer());
  }
  if (reference.startsWith("s3:")) return s3Get(referenceKey(reference));
  return readFile(localPath(reference));
}

export async function deleteVideo(reference: string): Promise<void> {
  if (reference.startsWith("cloudinary:")) {
    const parts = cloudinaryReferenceParts(reference);
    const config = cloudinaryConfig();
    if (!parts || !config) return;
    await deleteCloudinaryAsset(config, parts.publicId);
    return;
  }
  if (reference.startsWith("s3:")) {
    await s3Delete(referenceKey(reference));
    return;
  }
  await rm(localPath(reference), { force: true });
}

export function contentTypeForReference(reference: string): string {
  const ext = path.extname(referenceKey(reference)).slice(1);
  switch (ext) {
    case "mp4":
      return "video/mp4";
    case "webm":
      return "video/webm";
    case "mov":
      return "video/quicktime";
    case "m4v":
      return "video/x-m4v";
    default:
      return "application/octet-stream";
  }
}

/**
 * Short-lived playback URL for the cloud/S3 backends. Returns null for local
 * storage, where playback goes through the authorized route handler instead.
 *
 * Cloudinary returns a signed `private_download_url` for the authenticated
 * asset — never a permanent public `secure_url`.
 */
export function signedPlaybackUrl(reference: string, ttlSeconds = 300): string | null {
  if (reference.startsWith("cloudinary:")) {
    const parts = cloudinaryReferenceParts(reference);
    const config = cloudinaryConfig();
    if (!parts || !config) return null;
    return cloudinaryPrivateDownloadUrl(config, parts.publicId, parts.format, ttlSeconds);
  }
  if (!reference.startsWith("s3:")) return null;
  return s3PresignGet(referenceKey(reference), ttlSeconds);
}

/* ------------------------------------------------------------- S3 (SigV4) */

type S3Config = {
  endpoint: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
  region: string;
  forcePathStyle: boolean;
};

function s3Config(): S3Config | null {
  const endpoint = process.env.S3_ENDPOINT;
  const bucket = process.env.S3_BUCKET;
  const accessKeyId = process.env.S3_ACCESS_KEY_ID;
  const secretAccessKey = process.env.S3_SECRET_ACCESS_KEY;
  if (!endpoint || !bucket || !accessKeyId || !secretAccessKey) return null;
  return {
    endpoint: endpoint.replace(/\/+$/, ""),
    bucket,
    accessKeyId,
    secretAccessKey,
    region: process.env.S3_REGION || "auto",
    forcePathStyle: process.env.S3_FORCE_PATH_STYLE !== "false",
  };
}

function sha256Hex(data: Buffer | string): string {
  return createHash("sha256").update(data).digest("hex");
}

function hmac(key: Buffer | string, data: string): Buffer {
  return createHmac("sha256", key).update(data, "utf8").digest();
}

function rfc3161(date: Date): { amzDate: string; dateStamp: string } {
  const amzDate = date.toISOString().replace(/[:-]|\.\d{3}/g, "");
  return { amzDate, dateStamp: amzDate.slice(0, 8) };
}

function encodePath(value: string): string {
  return value
    .split("/")
    .map((segment) => encodeURIComponent(segment).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`))
    .join("/");
}

/** AWS Signature Version 4, scoped to `s3:GetObject` / `s3:PutObject` etc. */
function signRequest(input: {
  config: S3Config;
  method: string;
  key: string;
  query?: Record<string, string>;
  payload: Buffer | string;
  extraHeaders?: Record<string, string>;
  expiresIn?: number;
}): { url: string; headers: Record<string, string> } {
  const { config, method, key, payload } = input;
  const url = new URL(config.endpoint);
  const host = url.host;
  const basePath = url.pathname.replace(/\/+$/, "");
  const objectPath = `${basePath}/${config.forcePathStyle ? `${config.bucket}/` : ""}${encodePath(key)}`;
  const now = new Date();
  const { amzDate, dateStamp } = rfc3161(now);

  const query = { ...(input.query ?? {}) };
  const queryString = Object.keys(query)
    .sort()
    .map((k) => `${encodeURIComponent(k)}=${encodeURIComponent(query[k])}`)
    .join("&");

  const payloadHash = sha256Hex(typeof payload === "string" ? Buffer.from(payload, "utf8") : payload);

  const headers: Record<string, string> = {
    host,
    "x-amz-content-sha256": payloadHash,
    "x-amz-date": amzDate,
    ...(input.extraHeaders ?? {}),
  };

  const signedHeaderNames = Object.keys(headers).map((h) => h.toLowerCase()).sort();
  const canonicalHeaders = signedHeaderNames
    .map((name) => {
      const found = Object.keys(headers).find((h) => h.toLowerCase() === name)!;
      return `${name}:${String(headers[found]).trim().replace(/\s+/g, " ")}\n`;
    })
    .join("");
  const signedHeaders = signedHeaderNames.join(";");

  const canonicalRequest = [
    method,
    objectPath,
    queryString,
    canonicalHeaders,
    signedHeaders,
    payloadHash,
  ].join("\n");

  const scope = `${dateStamp}/${config.region}/s3/aws4_request`;
  const stringToSign = [
    "AWS4-HMAC-SHA256",
    amzDate,
    scope,
    sha256Hex(canonicalRequest),
  ].join("\n");

  const kDate = hmac(`AWS4${config.secretAccessKey}`, dateStamp);
  const kRegion = hmac(kDate, config.region);
  const kService = hmac(kRegion, "s3");
  const kSigning = hmac(kService, "aws4_request");
  const signature = createHmac("sha256", kSigning).update(stringToSign, "utf8").digest("hex");

  const authorization =
    `AWS4-HMAC-SHA256 Credential=${config.accessKeyId}/${scope}, ` +
    `SignedHeaders=${signedHeaders}, Signature=${signature}`;

  headers.authorization = authorization;

  const base = `${url.protocol}//${host}${objectPath}`;
  const finalUrl = queryString ? `${base}?${queryString}` : base;

  // Presigned URLs carry the signature in the query string instead of a header.
  if (input.expiresIn !== undefined) {
    const presignedQuery = new URLSearchParams(query);
    presignedQuery.set("X-Amz-Algorithm", "AWS4-HMAC-SHA256");
    presignedQuery.set("X-Amz-Credential", `${config.accessKeyId}/${scope}`);
    presignedQuery.set("X-Amz-Date", amzDate);
    presignedQuery.set("X-Amz-Expires", String(input.expiresIn));
    presignedQuery.set("X-Amz-SignedHeaders", "host");
    const canonicalRequestPresign = [
      "GET",
      objectPath,
      [...presignedQuery.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`).join("&"),
      `host:${host}\n`,
      "host",
      "UNSIGNED-PAYLOAD",
    ].join("\n");
    const sts = ["AWS4-HMAC-SHA256", amzDate, scope, sha256Hex(canonicalRequestPresign)].join("\n");
    const sig = createHmac("sha256", kSigning).update(sts, "utf8").digest("hex");
    presignedQuery.set("X-Amz-Signature", sig);
    return { url: `${base}?${presignedQuery.toString()}`, headers: {} };
  }

  return { url: finalUrl, headers };
}

async function s3Put(key: string, bytes: Buffer, contentType: string): Promise<void> {
  const config = s3Config();
  if (!config) throw new Error("S3 storage is not configured.");
  const { url, headers } = signRequest({
    config,
    method: "PUT",
    key,
    payload: bytes,
    extraHeaders: { "content-type": contentType },
  });
  const res = await fetch(url, { method: "PUT", headers, body: new Uint8Array(bytes) });
  if (!res.ok) {
    throw new Error(`Video upload to object storage failed (${res.status}).`);
  }
}

async function s3Get(key: string): Promise<Buffer> {
  const config = s3Config();
  if (!config) throw new Error("S3 storage is not configured.");
  const { url, headers } = signRequest({ config, method: "GET", key, payload: "" });
  const res = await fetch(url, { method: "GET", headers });
  if (!res.ok) throw new Error(`Video read failed (${res.status}).`);
  return Buffer.from(await res.arrayBuffer());
}

async function s3Delete(key: string): Promise<void> {
  const config = s3Config();
  if (!config) return;
  try {
    const { url, headers } = signRequest({ config, method: "DELETE", key, payload: "" });
    await fetch(url, { method: "DELETE", headers });
  } catch {
    /* best effort */
  }
}

function s3PresignGet(key: string, expiresInSeconds: number): string | null {
  const config = s3Config();
  if (!config) return null;
  return signRequest({ config, method: "GET", key, payload: "", expiresIn: expiresInSeconds }).url;
}
