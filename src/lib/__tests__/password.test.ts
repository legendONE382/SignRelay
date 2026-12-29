import { describe, expect, it } from "vitest";
import {
  hashPassword,
  normaliseEmail,
  validateEmail,
  validatePassword,
  verifyPassword,
} from "@/lib/password";

describe("password policy", () => {
  it("rejects passwords shorter than 10 characters", () => {
    expect(validatePassword("short1")).toMatch(/at least 10/);
    expect(validatePassword("Ab1")).toMatch(/at least 10/);
  });

  it("requires at least one letter and one number", () => {
    expect(validatePassword("abcdefghijkl")).toMatch(/letter and one number/);
    expect(validatePassword("1234567890")).toMatch(/letter and one number/);
  });

  it("rejects absurdly long passwords", () => {
    expect(validatePassword("a1".repeat(150))).toMatch(/200 characters/);
  });

  it("accepts a strong passphrase", () => {
    expect(validatePassword("correct-horse-9")).toBeNull();
  });
});

describe("email validation", () => {
  it("accepts ordinary addresses", () => {
    expect(validateEmail("maya@example.com")).toBeNull();
    expect(validateEmail("first.last+tag@sub.example.co.uk")).toBeNull();
  });

  it("rejects malformed addresses", () => {
    expect(validateEmail("")).not.toBeNull();
    expect(validateEmail("nope")).not.toBeNull();
    expect(validateEmail("no@tld")).not.toBeNull();
    expect(validateEmail("a b@c.com")).not.toBeNull();
    expect(validateEmail(`${"a".repeat(250)}@c.com`)).not.toBeNull();
  });

  it("normalises case and whitespace", () => {
    expect(normaliseEmail("  Maya@Example.COM ")).toBe("maya@example.com");
  });
});

describe("password hashing", () => {
  it("verifies a correct password and rejects a wrong one", async () => {
    const hash = await hashPassword("correct-horse-9");
    expect(hash).not.toContain("correct-horse-9");
    expect(await verifyPassword("correct-horse-9", hash)).toBe(true);
    expect(await verifyPassword("correct-horse-10", hash)).toBe(false);
  });

  it("produces a different hash each time (salted)", async () => {
    const a = await hashPassword("correct-horse-9");
    const b = await hashPassword("correct-horse-9");
    expect(a).not.toBe(b);
  });

  it("returns false for an empty or invalid stored hash", async () => {
    expect(await verifyPassword("anything", "")).toBe(false);
    expect(await verifyPassword("anything", "not-a-bcrypt-hash")).toBe(false);
  });
});
