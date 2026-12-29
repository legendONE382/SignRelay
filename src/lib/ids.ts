import { randomBytes, randomUUID } from "crypto";

/** Short, sortable-enough identifier with a type prefix (e.g. `conv_9f2a…`). */
export function newId(prefix: string): string {
  return `${prefix}_${randomUUID().replace(/-/g, "").slice(0, 20)}`;
}

/** Unguessable customer access reference, kept in an httpOnly cookie. */
export function newCustomerRef(): string {
  return randomBytes(18).toString("base64url");
}

/** Idempotency key reused across retries so repeated clicks never double-bill. */
export function newIdempotencyKey(): string {
  return randomUUID();
}

/** Human-friendly access code shown to a customer so they can return later. */
export function formatAccessCode(ref: string): string {
  const raw = ref.replace(/[^A-Za-z0-9]/g, "").toUpperCase().slice(0, 8).padEnd(8, "0");
  return `${raw.slice(0, 4)}-${raw.slice(4)}`;
}
