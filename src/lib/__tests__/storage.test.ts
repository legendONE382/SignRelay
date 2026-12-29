import { afterEach, describe, expect, it } from "vitest";
import {
  ALLOWED_VIDEO_MIMES,
  MAX_VIDEO_BYTES,
  contentTypeForReference,
  extensionForMime,
  referenceKey,
  signedPlaybackUrl,
  storageBackend,
  videoReferenceFor,
} from "@/lib/storage";

const originalEnv = { ...process.env };

afterEach(() => {
  for (const key of ["S3_ENDPOINT", "S3_BUCKET", "S3_ACCESS_KEY_ID", "S3_SECRET_ACCESS_KEY", "S3_REGION"]) {
    if (originalEnv[key] === undefined) delete process.env[key];
    else process.env[key] = originalEnv[key];
  }
});

function configureS3() {
  process.env.S3_ENDPOINT = "https://s3.example.com";
  process.env.S3_BUCKET = "signrelay-private";
  process.env.S3_ACCESS_KEY_ID = "test-access-key";
  process.env.S3_SECRET_ACCESS_KEY = "test-secret-key";
  process.env.S3_REGION = "eu-central-003";
}

describe("video reference generation", () => {
  it("uses the local backend when no S3 configuration is present", () => {
    delete process.env.S3_ENDPOINT;
    delete process.env.S3_BUCKET;
    expect(storageBackend()).toBe("local");
    expect(videoReferenceFor("conv_1", "msg_1", "video/webm")).toBe("local:conv_1/msg_1.webm");
  });

  it("uses the s3 backend when S3_ENDPOINT and S3_BUCKET are set", () => {
    configureS3();
    expect(storageBackend()).toBe("s3");
    expect(videoReferenceFor("conv_1", "msg_1", "video/mp4")).toBe("s3:conv_1/msg_1.mp4");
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
    expect(contentTypeForReference("local:odd.bin")).toBe("application/octet-stream");
  });

  it("strips the backend prefix to recover the object key", () => {
    expect(referenceKey("local:a/b.webm")).toBe("a/b.webm");
    expect(referenceKey("s3:a/b.webm")).toBe("a/b.webm");
    expect(referenceKey("plain/key")).toBe("plain/key");
  });

  it("never produces a public URL for local storage", () => {
    delete process.env.S3_ENDPOINT;
    expect(signedPlaybackUrl("local:conv_1/msg_1.webm")).toBeNull();
  });

  it("produces a signed URL only when S3 is configured", () => {
    configureS3();
    const url = signedPlaybackUrl("s3:conv_1/msg_1.webm", 300);
    expect(url).toMatch(/^https:\/\/s3\.example\.com\//);
    expect(url).toContain("X-Amz-Signature=");
    expect(url).toContain("X-Amz-Expires=300");
    // A presigned GET must never be a permanent public object path.
    expect(url).not.toContain("public");
  });
});
