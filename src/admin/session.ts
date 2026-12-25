import { createHash, randomBytes } from "node:crypto";
import type { Config } from "../config";
import { findUser, nowSeconds, type User } from "../db";
import type { App } from "../server";

const LIFE_SECONDS = 30 * 24 * 60 * 60;

// __Host- stops a site from planting a session cookie on the parent domain.
const cookieName = (cfg: Config) => (cfg.publicScheme === "https" ? "__Host-portal_session" : "portal_session");
const attributes = (cfg: Config, maxAge: number) =>
  `Path=/; Max-Age=${maxAge}; HttpOnly; SameSite=Lax${cfg.publicScheme === "https" ? "; Secure" : ""}`;
const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");

export const clearedCookie = (cfg: Config): string => `${cookieName(cfg)}=; ${attributes(cfg, 0)}`;

/** Call inside a transaction. Returns the Set-Cookie value. */
export function createSession(app: App, userId: number): string {
  const token = randomBytes(32).toString("base64url");
  const now = nowSeconds();
  app.db.query("DELETE FROM sessions WHERE expires_at <= ?").run(now);
  app.db.query("INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)").run(hashToken(token), userId, now + LIFE_SECONDS);
  return `${cookieName(app.config)}=${token}; ${attributes(app.config, LIFE_SECONDS)}`;
}

export function readSession(app: App, req: Request): { user: User; sessionHash: string } | null {
  const prefix = `${cookieName(app.config)}=`;
  const cookie = (req.headers.get("cookie") ?? "").split(";").map((c) => c.trim()).find((c) => c.startsWith(prefix));
  if (!cookie) return null;
  const sessionHash = hashToken(cookie.slice(prefix.length));
  const row = app.db
    .query<{ user_id: number }, [string, number]>("SELECT user_id FROM sessions WHERE token_hash = ? AND expires_at > ?")
    .get(sessionHash, nowSeconds());
  const user = row && findUser(app.db, row.user_id);
  return user ? { user, sessionHash } : null;
}
