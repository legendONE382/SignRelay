import { describe, expect, it } from "vitest";
import { decideVideoAccess, type VideoAccessContext } from "@/lib/video-access";

const sentByCustomer: VideoAccessContext = {
  videoSharingConsent: true,
  messageStatus: "sent",
  messageSenderRole: "customer",
};

describe("video authorization matrix", () => {
  it("always allows the owning customer", () => {
    expect(
      decideVideoAccess({ userId: "usr_owner", isOwner: true, isStaff: false }, sentByCustomer),
    ).toEqual({ allowed: true, viewer: "customer" });
  });

  it("allows the owner even when sharing consent is off", () => {
    expect(
      decideVideoAccess(
        { userId: "usr_owner", isOwner: true, isStaff: false },
        { ...sentByCustomer, videoSharingConsent: false },
      ),
    ).toEqual({ allowed: true, viewer: "customer" });
  });

  it("allows staff when sharing consent is on and the message was sent", () => {
    expect(
      decideVideoAccess({ userId: "usr_agent", isOwner: false, isStaff: true }, sentByCustomer),
    ).toEqual({ allowed: true, viewer: "staff" });
  });

  it("blocks staff when sharing consent is revoked", () => {
    expect(
      decideVideoAccess(
        { userId: "usr_agent", isOwner: false, isStaff: true },
        { ...sentByCustomer, videoSharingConsent: false },
      ),
    ).toEqual({ allowed: false, reason: "sharing_consent_off" });
  });

  it("blocks staff before the customer sends the message", () => {
    expect(
      decideVideoAccess(
        { userId: "usr_agent", isOwner: false, isStaff: true },
        { ...sentByCustomer, messageStatus: "processing" },
      ),
    ).toEqual({ allowed: false, reason: "sharing_consent_off" });
  });

  it("blocks staff from customer-approved agent replies", () => {
    expect(
      decideVideoAccess(
        { userId: "usr_agent", isOwner: false, isStaff: true },
        { ...sentByCustomer, messageSenderRole: "agent" },
      ),
    ).toEqual({ allowed: false, reason: "sharing_consent_off" });
  });

  it("hides the recording from anonymous users", () => {
    expect(decideVideoAccess(null, sentByCustomer)).toEqual({
      allowed: false,
      reason: "anonymous",
    });
  });

  it("hides the recording from signed-in outsiders", () => {
    expect(
      decideVideoAccess({ userId: "usr_other", isOwner: false, isStaff: false }, sentByCustomer),
    ).toEqual({ allowed: false, reason: "hidden" });
  });
});
