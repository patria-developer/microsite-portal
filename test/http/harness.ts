// Starts the real server, as src/main.ts does, and talks to it over HTTP.
import { Database } from "bun:sqlite";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { adminOrigin } from "../../src/config";
import { startServer } from "../../src/server";

export type Req = {
  method?: string;
  cookie?: string;
  origin?: string | null;
  headers?: Record<string, string>;
  body?: FormData | URLSearchParams | string | Uint8Array | ReadableStream<Uint8Array>;
};
export type Member = { id: number; email: string; password: string; cookie: string };

export interface Portal {
  baseDomain: string;
  adminOrigin: string;
  port: number;
  dataDir: string;
  owner: Member;
  admin(path: string, req?: Req): Promise<Response>;
  site(name: string, path: string, req?: Req): Promise<Response>;
  signIn(email: string, password: string): Promise<string>;
  addMember(p: { canPrepare: boolean; canPublish: boolean }): Promise<Member>;
  stop(): Promise<void>;
}

export async function startPortal(opts: { env?: Record<string, string>; dataDir?: string } = {}): Promise<Portal> {
  const dataDir = opts.dataDir ?? mkdtempSync(join(tmpdir(), "portal-test-"));
  const removeData = () => {
    if (!opts.dataDir) rmSync(dataDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  };
  const env = {
    BASE_DOMAIN: "example.test",
    PUBLIC_SCHEME: "https",
    PORT: "0",
    DATA_DIR: dataDir,
    OWNER_EMAIL: "owner@example.test",
    OWNER_PASSWORD: "owner password 1",
    ...opts.env,
  };
  const server = await startServer(env, { hostname: "127.0.0.1" }).catch((e) => {
    removeData();
    throw e;
  });
  const baseDomain = server.config.baseDomain;
  const origin = adminOrigin(server.config);
  let members = 0;

  function send(host: string, path: string, req: Req, defaultOrigin: string | null): Promise<Response> {
    const method = req.method ?? (req.body === undefined ? "GET" : "POST");
    const headers: Record<string, string> = { host, ...req.headers };
    if (req.cookie) headers.cookie = req.cookie;
    const from = req.origin !== undefined ? req.origin : method === "GET" || method === "HEAD" ? null : defaultOrigin;
    if (from !== null) headers.origin = from;
    return fetch(`http://127.0.0.1:${server.port}${path}`, { method, headers, body: req.body as BodyInit, redirect: "manual" });
  }
  const userId = (email: string) => {
    const db = new Database(join(dataDir, "portal.db"));
    try {
      return db.query<{ id: number }, [string]>("SELECT id FROM users WHERE email = ?").get(email)!.id;
    } finally {
      db.close();
    }
  };

  const portal: Portal = {
    baseDomain,
    adminOrigin: origin,
    port: server.port,
    dataDir,
    owner: { id: 0, email: env.OWNER_EMAIL, password: env.OWNER_PASSWORD, cookie: "" },
    admin: (path, req = {}) => send(`portal.${baseDomain}`, path, req, origin),
    site: (name, path, req = {}) => send(`${name}.${baseDomain}`, path, req, null),
    async signIn(email, password) {
      const res = await portal.admin("/login", { body: new URLSearchParams({ email, password }) });
      const cookie = res.headers.get("set-cookie")?.split(";")[0];
      if (res.status !== 303 || !cookie) throw new Error(`Sign-in of ${email} failed with status ${res.status}`);
      return cookie;
    },
    async addMember({ canPrepare, canPublish }) {
      const email = `member-${++members}-${Date.now()}@example.test`;
      const password = "member password 1";
      const body = new URLSearchParams({ email, password });
      if (canPrepare) body.set("can_prepare", "1");
      if (canPublish) body.set("can_publish", "1");
      const res = await portal.admin("/team", { cookie: portal.owner.cookie, body });
      if (res.status !== 303) throw new Error(`Adding a member failed with status ${res.status}`);
      return { id: userId(email), email, password, cookie: await portal.signIn(email, password) };
    },
    async stop() {
      await server.stop();
      removeData();
    },
  };
  try {
    portal.owner.id = userId(env.OWNER_EMAIL);
    portal.owner.cookie = await portal.signIn(env.OWNER_EMAIL, env.OWNER_PASSWORD);
  } catch (e) {
    await portal.stop();
    throw e;
  }
  return portal;
}
