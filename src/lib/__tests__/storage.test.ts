import { afterEach, describe, expect, it, vi } from "vitest";
import {
  ALLOWED_VIDEO_MIMES,
  MAX_VIDEO_BYTES,
  cloudinaryReferenceParts,
  contentTypeForReference,
  deleteVideo,
  extensionForMime,
  readVideo,
  referenceKey,
  saveVideo,
  signedPlaybackUrl,
  storageBackend,
  videoReferenceFor,
} from "@/lib/storage";

const originalEnv = { ...process.env };

const MANAGED_KEYS = [
  "S3_ENDPOINT",
  "S3_BUCKET",
  "S3_ACCESS_KEY_ID",
  "S3_SECRET_ACCESS_KEY",
  "S3_REGION",
  "CLOUDINARY_CLOUD_NAME",
  "CLOUDINARY_API_KEY",
  "CLOUDINARY_API_SECRET",
  "VERCEL",
];

afterEach(() => {
  vi.unstubAllGlobals();
  for (const key of MANAGED_KEYS) {
    if (originalEnv[key] === undefined) delete process.env[key];
    else process.env[key] = originalEnv[key];
  }
});

function clearStorageEnv() {
  delete process.env.S3_ENDPOINT;
  delete process.env.S3_BUCKET;
  delete process.env.CLOUDINARY_CLOUD_NAME;
  delete process.env.CLOUDINARY_API_KEY;
  delete process.env.CLOUDINARY_API_SECRET;
  delete process.env.VERCEL;
}

function configureS3() {
  process.env.S3_ENDPOINT = "https://s3.example.com";
  process.env.S3_BUCKET = "signrelay-private";
  process.env.S3_ACCESS_KEY_ID = "test-access-key";
  process.env.S3_SECRET_ACCESS_KEY = "test-secret-key";
  process.env.S3_REGION = "eu-central-003";
}

function configureCloudinary() {
  process.env.CLOUDINARY_CLOUD_NAME = "qenk31ql";
  process.env.CLOUDINARY_API_KEY = "test-api-key";
  process.env.CLOUDINARY_API_SECRET = "test-api-secret";
}

describe("video reference generation", () => {
  it("uses the local backend when nothing is configured", () => {
    clearStorageEnv();
    expect(storageBackend()).toBe("local");
    expect(videoReferenceFor("conv_1", "msg_1", "video/webm")).toBe("local:conv_1/msg_1.webm");
  });

  it("uses the s3 backend when S3_ENDPOINT and S3_BUCKET are set", () => {
    clearStorageEnv();
    configureS3();
    expect(storageBackend()).toBe("s3");
    expect(videoReferenceFor("conv_1", "msg_1", "video/mp4")).toBe("s3:conv_1/msg_1.mp4");
  });

  it("prefers Cloudinary whenever its credentials are present", () => {
    clearStorageEnv();
    configureS3();
    configureCloudinary();
    expect(storageBackend()).toBe("cloudinary");
    expect(videoReferenceFor("conv_1", "msg_1", "video/mp4")).toBe(
      "cloudinary:signrelay/conv_1/msg_1.mp4",
    );
  });

  it("requires all three Cloudinary variables", () => {
    clearStorageEnv();
    process.env.CLOUDINARY_CLOUD_NAME = "qenk31ql";
    process.env.CLOUDINARY_API_KEY = "test-api-key";
    expect(storageBackend()).toBe("local");
  });

  it("refuses unsupported mime types", () => {
    expect(videoReferenceFor("c", "m", "application/pdf")).toBeNull();
    expect(videoReferenceFor("c", "m", "image/png")).toBeNull();
    expect(extensionForMime("video/quicktime")).toBe("mov");
    expect(extensionForMime("VIDEO/WEBM; codecs=vp9")).toBe("webm");
  });

  it("only allows documented video formats", () => {
    expect(ALLOWED_VIDEO_MIMES).toEqual(["video/mp4", "video/webm", "video/quicktime", "video/x-m4v"]);
    expect(MAX_VIDEO_BYTES).toBe(200 * 1024 * 1024);
  });

  it("derives the content type from the stored reference", () => {
    expect(contentTypeForReference("local:conv_1/msg_1.webm")).toBe("video/webm");
    expect(contentTypeForReference("s3:conv_1/msg_1.mp4")).toBe("video/mp4");
    expect(contentTypeForReference("cloudinary:signrelay/conv_1/msg_1.mov")).toBe("video/quicktime");
    expect(contentTypeForReference("local:odd.bin")).toBe("application/octet-stream");
  });

  it("strips the backend prefix to recover the object key", () => {
    expect(referenceKey("local:a/b.webm")).toBe("a/b.webm");
    expect(referenceKey("s3:a/b.webm")).toBe("a/b.webm");
    expect(referenceKey("cloudinary:signrelay/a/b.webm")).toBe("signrelay/a/b.webm");
    expect(referenceKey("plain/key")).toBe("plain/key");
  });

  it("splits a Cloudinary reference into public id and format", () => {
    expect(cloudinaryReferenceParts("cloudinary:signrelay/conv_1/msg_1.mp4")).toEqual({
      publicId: "signrelay/conv_1/msg_1",
      format: "mp4",
    });
    expect(cloudinaryReferenceParts("local:conv_1/msg_1.mp4")).toBeNull();
    expect(cloudinaryReferenceParts("cloudinary:no-extension")).toBeNull();
  });

  it("never produces a public URL for local storage", () => {
    clearStorageEnv();
    expect(signedPlaybackUrl("local:conv_1/msg_1.webm")).toBeNull();
  });

  it("produces a signed URL only when S3 is configured", () => {
    clearStorageEnv();
    configureS3();
    const url = signedPlaybackUrl("s3:conv_1/msg_1.webm", 300);
    expect(url).toMatch(/^https:\/\/s3\.example\.com\//);
    expect(url).toContain("X-Amz-Signature=");
    expect(url).toContain("X-Amz-Expires=300");
    // A presigned GET must never be a permanent public object path.
    expect(url).not.toContain("public");
  });
});

describe("Cloudinary storage backend", () => {
  it("returns a short-lived private download URL, never a public secure_url", () => {
    clearStorageEnv();
    configureCloudinary();
    const url = signedPlaybackUrl("cloudinary:signrelay/conv_1/msg_1.mp4", 300);
    expect(url).toMatch(/^https:\/\/api\.cloudinary\.com\/v1_1\/qenk31ql\/video\/download\?/);
    expect(url).toContain("type=authenticated");
    expect(url).toContain("format=mp4");
    expect(url).toContain("public_id=signrelay%2Fconv_1%2Fmsg_1");
    expect(url).toContain("expires_at=");
    expect(url).toContain("signature=");
    expect(url).not.toContain("secure_url");
    expect(url).not.toContain("test-api-secret");
  });

  it("honours the requested expiry window", () => {
    clearStorageEnv();
    configureCloudinary();
    const url = new URL(signedPlaybackUrl("cloudinary:signrelay/conv_1/msg_1.webm", 300)!);
    const expiresAt = Number(url.searchParams.get("expires_at"));
    const timestamp = Number(url.searchParams.get("timestamp"));
    expect(expiresAt - timestamp).toBe(300);
  });

  it("returns null when Cloudinary is not configured", () => {
    clearStorageEnv();
    expect(signedPlaybackUrl("cloudinary:signrelay/conv_1/msg_1.mp4")).toBeNull();
  });

  it("reads the bytes through the private download URL", async () => {
    clearStorageEnv();
    configureCloudinary();
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(new Uint8Array([1, 2, 3, 4]), { status: 200 }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const bytes = await readVideo("cloudinary:signrelay/conv_1/msg_1.mp4");
    expect([...bytes]).toEqual([1, 2, 3, 4]);

    const [url] = fetchMock.mock.calls[0] as [string];
    expect(url).toContain("type=authenticated");
    expect(url).toContain("signature=");
  });

  it("reports a failed read", async () => {
    clearStorageEnv();
    configureCloudinary();
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("", { status: 401 })));
    await expect(readVideo("cloudinary:signrelay/conv_1/msg_1.mp4")).rejects.toThrow(
      /Video read failed \(401\)/,
    );
  });

  it("deletes the Cloudinary asset when a message is discarded", async () => {
    clearStorageEnv();
    configureCloudinary();
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ deleted: {} }), { status: 200 }),
    );
    vi.stubGlobal("fetch", fetchMock);

    await deleteVideo("cloudinary:signrelay/conv_1/msg_1.mp4");

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(init.method).toBe("DELETE");
    expect(url).toContain("/resources/video/authenticated");
    expect(url).toContain("public_ids%5B%5D=signrelay%2Fconv_1%2Fmsg_1");
  });

  it("does not throw when Cloudinary is not configured for a delete", async () => {
    clearStorageEnv();
    await expect(deleteVideo("cloudinary:signrelay/conv_1/msg_1.mp4")).resolves.toBeUndefined();
  });

  it("refuses local writes on Vercel without cloud storage", async () => {
    clearStorageEnv();
    process.env.VERCEL = "1";
    await expect(saveVideo("local:conv_1/msg_1.webm", Buffer.from("x"))).rejects.toThrow(
      /not configured/i,
    );
  });
});
