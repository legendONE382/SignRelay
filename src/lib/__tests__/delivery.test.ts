import { describe, expect, it } from "vitest";
import {
  buildMailtoUrl,
  buildWhatsAppUrl,
  generateProfessionalMessage,
  normalizeWhatsAppNumber,
  validateEmail,
  validateWhatsAppNumber,
} from "@/lib/delivery";

describe("WhatsApp number normalization", () => {
  it("strips spaces, brackets, hyphens and leading plus", () => {
    expect(normalizeWhatsAppNumber("+1 (555) 123-4567")).toBe("15551234567");
    expect(normalizeWhatsAppNumber("  +44 20 7946 0958  ")).toBe("442079460958");
  });

  it("rejects too-short numbers", () => {
    const r = validateWhatsAppNumber("12345");
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/at least 8 digits/);
  });

  it("rejects numbers that do not start with a country code", () => {
    const r = validateWhatsAppNumber("0123456789");
    expect(r.ok).toBe(false);
  });

  it("accepts a valid international number", () => {
    const r = validateWhatsAppNumber("+1 555 123 4567");
    expect(r.ok).toBe(true);
    expect(r.normalized).toBe("15551234567");
  });
});

describe("buildWhatsAppUrl", () => {
  it("builds a wa.me URL with encoded text", () => {
    const url = buildWhatsAppUrl("+1 555 123 4567", "Hello world\nLine two");
    expect(url).toMatch(/^https:\/\/wa\.me\/15551234567\?text=/);
    expect(url).toContain(encodeURIComponent("Hello world\nLine two").replace(/%20/g, "%20"));
    expect(url).not.toContain("+");
    // number must have no separators
    expect(url.split("?")[0]).toBe("https://wa.me/15551234567");
  });

  it("encodes special characters", () => {
    const url = buildWhatsAppUrl("+44 20 7946 0958", "a&b=c?d#e");
    expect(url).toContain(encodeURIComponent("a&b=c?d#e"));
  });
});

describe("buildMailtoUrl", () => {
  it("includes recipient, subject and body", () => {
    const url = buildMailtoUrl("support@biz.com", "Help", "Hello\nWorld");
    expect(url).toMatch(/^mailto:support@biz\.com\?/);
    expect(url).toContain("subject=" + encodeURIComponent("Help"));
    expect(url).toContain("body=" + encodeURIComponent("Hello\nWorld"));
  });

  it("omits empty subject/body", () => {
    const url = buildMailtoUrl("a@b.com", "", "");
    expect(url).toBe("mailto:a@b.com");
  });

  it("encodes newlines as %0A not +", () => {
    const url = buildMailtoUrl("a@b.com", "s", "line1\nline2");
    expect(url).toContain("%0A");
    expect(url).not.toContain("+");
  });
});

describe("validateEmail", () => {
  it("accepts valid emails", () => {
    expect(validateEmail("a@b.com")).toBe(true);
    expect(validateEmail("first.last+tag@sub.example.co")).toBe(true);
  });
  it("rejects invalid emails", () => {
    expect(validateEmail("not-an-email")).toBe(false);
    expect(validateEmail("a@b")).toBe(false);
    expect(validateEmail("")).toBe(false);
  });
});

describe("generateProfessionalMessage", () => {
  it("preserves the approved text verbatim", () => {
    const approved = "I ordered a black shoe but received brown.";
    const out = generateProfessionalMessage({ approvedText: approved, channel: "email" });
    expect(out).toContain(approved);
  });

  it("adds a greeting and closing but no new claims", () => {
    const out = generateProfessionalMessage({ approvedText: "Help me.", channel: "whatsapp" });
    expect(out.startsWith("Hello,")).toBe(true);
    expect(out).toContain("Best regards");
    // no delivery claims
    expect(out.toLowerCase()).not.toContain("delivered");
    expect(out.toLowerCase()).not.toContain("read");
  });

  it("includes reference number when provided", () => {
    const out = generateProfessionalMessage({
      approvedText: "Help me.",
      referenceNumber: "SR-123",
      channel: "email",
    });
    expect(out).toContain("Reference: SR-123");
  });
});