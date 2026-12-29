/**
 * Universal communication bridge — builds the external-application handoff
 * (WhatsApp Click-to-Chat URL and mailto link) from a customer-approved
 * message. Nothing is sent by SignRelay itself; these URLs only prefill the
 * customer's own Email / WhatsApp application.
 */

import { newId } from "@/lib/ids";

export type DeliveryChannel = "email" | "whatsapp";

export const MIN_WHATSAPP_DIGITS = 8;
export const MAX_WHATSAPP_DIGITS = 15;

/** Strip everything that is not a digit and drop a leading plus / country code markers. */
export function normalizeWhatsAppNumber(raw: string): string {
  const digits = String(raw ?? "").replace(/[^\d]/g, "");
  return digits;
}

export function validateWhatsAppNumber(raw: string): { ok: boolean; normalized: string; error?: string } {
  const normalized = normalizeWhatsAppNumber(raw);
  if (normalized.length < MIN_WHATSAPP_DIGITS) {
    return { ok: false, normalized, error: "Enter a phone number with country code (at least 8 digits)." };
  }
  if (normalized.length > MAX_WHATSAPP_DIGITS) {
    return { ok: false, normalized, error: "That number looks too long. Include country code, no spaces." };
  }
  if (!/^[1-9]\d+$/.test(normalized)) {
    return { ok: false, normalized, error: "Phone number must start with a country code (1–9)." };
  }
  return { ok: true, normalized };
}

export function validateEmail(value: string): boolean {
  const v = String(value ?? "").trim();
  return v.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v);
}

/** URL-safe percent encoding that also encodes newlines as %0A (not +). */
function encodeParam(value: string): string {
  return encodeURIComponent(value).replace(/%20/g, "%20");
}

export function buildWhatsAppUrl(recipient: string, message: string): string {
  const { normalized } = validateWhatsAppNumber(recipient);
  const number = normalized || normalizeWhatsAppNumber(recipient);
  return `https://wa.me/${number}?text=${encodeParam(message)}`;
}

export function buildMailtoUrl(recipient: string, subject: string, body: string): string {
  const params: string[] = [];
  if (subject.trim()) params.push(`subject=${encodeParam(subject)}`);
  if (body.trim()) params.push(`body=${encodeParam(body)}`);
  const query = params.length ? `?${params.join("&")}` : "";
  return `mailto:${recipient.trim()}${query}`;
}

/**
 * Wrap the approved translation in a short, polite, professional message.
 * The approved text is preserved verbatim inside the body; only a neutral
 * greeting and closing are added. No claims or commitments are introduced.
 */
export function generateProfessionalMessage(input: {
  approvedText: string;
  recipientName?: string;
  referenceNumber?: string;
  channel: DeliveryChannel;
}): string {
  const approved = input.approvedText.trim();
  const greeting = "Hello,";
  const closing =
    "Thank you for your time and help.\n\nBest regards,\nA SignRelay customer";
  const refLine = input.referenceNumber?.trim()
    ? `\n\nReference: ${input.referenceNumber.trim()}`
    : "";
  return `${greeting}\n\n${approved}${refLine}\n\n${closing}`;
}

export function newDeliveryId(): string {
  return newId("odl");
}

export function channelLabel(channel: DeliveryChannel): string {
  return channel === "whatsapp" ? "WhatsApp" : "Email";
}

export function honestStatus(channel: DeliveryChannel, opened: boolean): string {
  if (!opened) return "draft_prepared";
  return channel === "whatsapp" ? "opened_externally" : "opened_externally";
}