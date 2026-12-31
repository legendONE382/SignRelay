/**
 * Shared video constraints.
 *
 * Kept free of server-only imports (fs, crypto, the Cloudinary SDK) so the
 * composer can validate a recording before it starts an upload without pulling
 * any backend code into the client bundle.
 */

const MIME_BY_EXTENSION: Record<string, string> = {
  mp4: "video/mp4",
  webm: "video/webm",
  mov: "video/quicktime",
  m4v: "video/x-m4v",
};

export const EXT_BY_MIME: Record<string, string> = Object.fromEntries(
  Object.entries(MIME_BY_EXTENSION).map(([ext, mime]) => [mime, ext]),
);

export const ALLOWED_VIDEO_MIMES = Object.keys(EXT_BY_MIME);
export const CLOUDINARY_ALLOWED_FORMATS = Object.keys(MIME_BY_EXTENSION);

/** 200 MB upload ceiling — Sign-Speak accepts far more, this is a product limit. */
export const MAX_VIDEO_BYTES = 200 * 1024 * 1024;

export function extensionForMime(mime: string): string | null {
  return EXT_BY_MIME[mime.split(";")[0].trim().toLowerCase()] ?? null;
}

export function mimeForExtension(extension: string): string | null {
  return MIME_BY_EXTENSION[extension.trim().toLowerCase()] ?? null;
}
