import { createHmac, timingSafeEqual } from "node:crypto";
import { ID_PATTERN } from "./ids";

export const PREVIEW_LINK_HOURS = 24;

const TOKEN = new RegExp(`^(${ID_PATTERN})\\.(${ID_PATTERN})\\.([A-Za-z0-9_-]{43})$`);

const sign = (secret: Uint8Array, payload: string) =>
  createHmac("sha256", secret).update(`preview:${payload}`).digest("base64url");

export function signPreviewToken(secret: Uint8Array, p: { versionId: number; expiresAt: number }): string {
  const payload = `${p.versionId}.${p.expiresAt}`;
  return `${payload}.${sign(secret, payload)}`;
}

/** The version id, or null for every kind of bad token. */
export function readPreviewToken(secret: Uint8Array, token: string, nowSeconds: number): number | null {
  const parts = TOKEN.exec(token);
  if (!parts) return null;
  const [, versionId, expiresAt, signature] = parts as unknown as [string, string, string, string];
  // Compared as text: several last characters decode to the same bytes.
  if (!timingSafeEqual(Buffer.from(signature), Buffer.from(sign(secret, `${versionId}.${expiresAt}`)))) return null;
  return nowSeconds < Number(expiresAt) ? Number(versionId) : null;
}
