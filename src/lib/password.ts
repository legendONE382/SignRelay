import bcrypt from "bcryptjs";

/**
 * Password hashing.
 *
 * bcrypt with a work factor of 12 — an established, peer-reviewed KDF shipped as
 * a pure-JS library so it behaves identically in local dev, CI and serverless
 * runtimes (no native build step to fail at deploy time).
 *
 * Hashes are stored in `users.password_hash`. Plaintext never leaves this module
 * and is never logged.
 */

const WORK_FACTOR = 12;

export async function hashPassword(plaintext: string): Promise<string> {
  return bcrypt.hash(plaintext, WORK_FACTOR);
}

export async function verifyPassword(plaintext: string, hash: string): Promise<boolean> {
  if (!hash) return false;
  try {
    return await bcrypt.compare(plaintext, hash);
  } catch {
    return false;
  }
}

/** Password policy — long passphrases beat short complexity rules. */
export function validatePassword(password: string): string | null {
  if (password.length < 10) return "Password must be at least 10 characters long.";
  if (password.length > 200) return "Password must be 200 characters or fewer.";
  if (!/[a-zA-Z]/.test(password) || !/[0-9]/.test(password)) {
    return "Password must contain at least one letter and one number.";
  }
  return null;
}

export function validateEmail(email: string): string | null {
  const value = email.trim();
  if (value.length === 0 || value.length > 254) return "Enter a valid email address.";
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(value)) return "Enter a valid email address.";
  return null;
}

export function normaliseEmail(email: string): string {
  return email.trim().toLowerCase();
}
