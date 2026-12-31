import { createHash } from "crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  assetBelongsTo,
  cloudinaryPublicId,
  createVideoUploadSignature,
  deleteCloudinaryAsset,
  fetchCloudinaryAsset,
  listCloudinaryAssets,
  verifyCloudinaryUpload,
  type CloudinaryAsset,
  type CloudinaryConfig,
  type ExpectedOwnership,
} from "@/lib/cloudinary";
import { MAX_VIDEO_BYTES } from "@/lib/video-limits";

const config: CloudinaryConfig = {
  cloudName: "qenk31ql",
  apiKey: "1234567890",
  apiSecret: "test-api-secret",
};

const expected: ExpectedOwnership = {
  publicId: "signrelay/conv_1/msg_abc123",
  conversationId: "conv_1",
  messageId: "msg_abc123",
  userId: "usr_1",
  organizationId: "org_1",
};

function validAsset(overrides: Partial<CloudinaryAsset> = {}): CloudinaryAsset {
  return {
    public_id: expected.publicId,
    type: "authenticated",
    resource_type: "video",
    format: "mp4",
    bytes: 4096,
    created_at: new Date().toISOString(),
    context: {
      custom: {
        message_id: expected.messageId,
        conversation_id: expected.conversationId,
        organization_id: expected.organizationId,
        user_id: expected.userId,
      },
    },
    ...overrides,
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("Cloudinary upload signatures", () => {
  it("signs only the server-generated parameters", () => {
    const signature = createVideoUploadSignature({
      config,
      organizationId: "org_1",
      conversationId: "conv_1",
      userId: "usr_1",
      messageId: "msg_abc123",
      now: 1_700_000_000_000,
    });

    expect(signature.params).toEqual({
      public_id: "signrelay/conv_1/msg_abc123",
      timestamp: "1700000000",
      type: "authenticated",
      overwrite: "false",
      context:
        "message_id=msg_abc123|conversation_id=conv_1|organization_id=org_1|user_id=usr_1",
      allowed_formats: "mp4,webm,mov,m4v",
    });
    expect(signature.messageId).toBe("msg_abc123");
    expect(signature.publicId).toBe("signrelay/conv_1/msg_abc123");
    expect(signature.uploadUrl).toBe(
      "https://api.cloudinary.com/v1_1/qenk31ql/video/upload",
    );
    expect(signature.apiKey).toBe(config.apiKey);
  });

  it("produces the documented SHA-1 signature", () => {
    const signature = createVideoUploadSignature({
      config,
      organizationId: "org_1",
      conversationId: "conv_1",
      userId: "usr_1",
      messageId: "msg_abc123",
      now: 1_700_000_000_000,
    });
    const toSign = Object.entries(signature.params)
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([key, value]) => `${key}=${value}`)
      .join("&");
    const expectedSignature = createHash("sha1")
      .update(`${toSign}${config.apiSecret}`)
      .digest("hex");
    expect(signature.signature).toBe(expectedSignature);
    expect(signature.signature).toMatch(/^[0-9a-f]{40}$/);
  });

  it("never leaks the API secret", () => {
    const signature = createVideoUploadSignature({
      config,
      organizationId: "org_1",
      conversationId: "conv_1",
      userId: "usr_1",
      messageId: "msg_abc123",
    });
    expect(JSON.stringify(signature)).not.toContain(config.apiSecret);
    expect(signature.params).not.toHaveProperty("api_secret");
  });

  it("signs exactly the allow-listed parameter set", () => {
    const signature = createVideoUploadSignature({
      config,
      organizationId: "org_1",
      conversationId: "conv_1",
      userId: "usr_1",
      messageId: "msg_abc123",
    });
    expect(Object.keys(signature.params).sort()).toEqual([
      "allowed_formats",
      "context",
      "overwrite",
      "public_id",
      "timestamp",
      "type",
    ]);
    // Every signed parameter is server-controlled; the client cannot add one.
    expect(signature.params.overwrite).toBe("false");
    expect(signature.params.type).toBe("authenticated");
  });

  it("rejects identifiers that could escape the folder", () => {
    expect(() => cloudinaryPublicId("../evil", "msg_abc123")).toThrow();
    expect(() => cloudinaryPublicId("conv_1", "msg/abc")).toThrow();
  });
});

describe("Cloudinary asset verification", () => {
  it("accepts a well-formed authenticated video", () => {
    expect(verifyCloudinaryUpload(validAsset(), expected)).toEqual({
      format: "mp4",
      bytes: 4096,
      mime: "video/mp4",
    });
  });

  it("rejects a missing asset", () => {
    expect(() => verifyCloudinaryUpload(null, expected)).toThrowError(
      /could not be found/i,
    );
  });

  it("rejects a mismatched public id", () => {
    expect(() =>
      verifyCloudinaryUpload(validAsset({ public_id: "signrelay/other/msg" }), expected),
    ).toThrowError(/does not match/i);
  });

  it("rejects an asset that is not private", () => {
    expect(() =>
      verifyCloudinaryUpload(validAsset({ type: "upload" }), expected),
    ).toThrowError(/not stored privately/i);
  });

  it("rejects a non-video resource", () => {
    expect(() =>
      verifyCloudinaryUpload(validAsset({ resource_type: "image" }), expected),
    ).toThrowError(/not a video/i);
  });

  it("rejects unsupported formats", () => {
    expect(() =>
      verifyCloudinaryUpload(validAsset({ format: "avi" }), expected),
    ).toThrowError(/Unsupported video format/i);
  });

  it("rejects an empty asset", () => {
    expect(() =>
      verifyCloudinaryUpload(validAsset({ bytes: 0 }), expected),
    ).toThrowError(/empty/i);
  });

  it("rejects uploads above the 200 MB limit", () => {
    expect(() =>
      verifyCloudinaryUpload(validAsset({ bytes: MAX_VIDEO_BYTES + 1 }), expected),
    ).toThrowError(/larger than 200 MB/i);
  });

  it("rejects ownership metadata that names another user", () => {
    const asset = validAsset();
    asset.context = {
      custom: {
        ...asset.context!.custom,
        user_id: "usr_attacker",
      },
    };
    expect(() => verifyCloudinaryUpload(asset, expected)).toThrowError(
      /does not belong to this request/i,
    );
    expect(assetBelongsTo(asset, expected)).toBe(false);
  });

  it("rejects ownership metadata that names another conversation", () => {
    const asset = validAsset();
    asset.context = {
      custom: { ...asset.context!.custom, conversation_id: "conv_other" },
    };
    expect(() => verifyCloudinaryUpload(asset, expected)).toThrowError(
      /does not belong to this request/i,
    );
  });

  it("rejects an upload that is older than the accepted window", () => {
    const created_at = new Date(Date.now() - 48 * 60 * 60 * 1000).toISOString();
    expect(() =>
      verifyCloudinaryUpload(validAsset({ created_at }), expected),
    ).toThrowError(/expired/i);
  });
});

describe("Cloudinary Admin API", () => {
  it("looks the asset up through the authenticated endpoint", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify(validAsset()), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );
    const asset = await fetchCloudinaryAsset(config, expected.publicId, fetchMock as unknown as typeof fetch);

    expect(asset.public_id).toBe(expected.publicId);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(
      "https://api.cloudinary.com/v1_1/qenk31ql/resources/video/authenticated/signrelay/conv_1/msg_abc123",
    );
    const authorization = (init.headers as Record<string, string>).Authorization;
    expect(authorization).toBe(
      `Basic ${Buffer.from(`${config.apiKey}:${config.apiSecret}`).toString("base64")}`,
    );
  });

  it("reports a missing asset as not found", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response("", { status: 404 }));
    await expect(
      fetchCloudinaryAsset(config, expected.publicId, fetchMock as unknown as typeof fetch),
    ).rejects.toMatchObject({ status: 404, code: "asset_not_found" });
  });

  it("treats a Cloudinary outage as a storage error", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response("", { status: 503 }));
    await expect(
      fetchCloudinaryAsset(config, expected.publicId, fetchMock as unknown as typeof fetch),
    ).rejects.toMatchObject({ status: 502, code: "storage_error" });
  });

  it("treats an unreachable Cloudinary as a storage error", async () => {
    const fetchMock = vi.fn().mockRejectedValue(new Error("ECONNRESET"));
    await expect(
      fetchCloudinaryAsset(config, expected.publicId, fetchMock as unknown as typeof fetch),
    ).rejects.toMatchObject({ status: 502, code: "storage_unavailable" });
  });

  it("deletes an asset by public id", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ deleted: { [expected.publicId]: "deleted" } }), {
        status: 200,
      }),
    );
    await deleteCloudinaryAsset(config, expected.publicId, fetchMock as unknown as typeof fetch);

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(init.method).toBe("DELETE");
    expect(url).toContain("/resources/video/authenticated?");
    expect(url).toContain("public_ids%5B%5D=signrelay%2Fconv_1%2Fmsg_abc123");
  });

  it("surfaces a failed delete", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response("", { status: 500 }));
    await expect(
      deleteCloudinaryAsset(config, expected.publicId, fetchMock as unknown as typeof fetch),
    ).rejects.toThrow(/delete failed/i);
  });

  it("lists uploads under the SignRelay folder for cleanup", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ resources: [validAsset()], next_cursor: null }), {
        status: 200,
      }),
    );
    const result = await listCloudinaryAssets(config, {
      prefix: "signrelay/",
      maxResults: 50,
      sortBy: "created_at",
      direction: "asc",
      fetchImpl: fetchMock as unknown as typeof fetch,
    });

    expect(result.resources).toHaveLength(1);
    const [url] = fetchMock.mock.calls[0] as [string];
    expect(url).toContain("prefix=signrelay%2F");
    expect(url).toContain("max_results=50");
    expect(url).toContain("sort_by=created_at");
    expect(url).toContain("direction=asc");
  });
});
