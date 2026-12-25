import type { Database } from "bun:sqlite";
import { randomBytes } from "node:crypto";
import { handleAdmin } from "./admin/router";
import { SignInLimit } from "./admin/signInLimit";
import { SettingsError, dataDirOf, loadConfig, ownerProblems, type Config, type Env } from "./config";
import { findSiteByName, hasOwner, nowSeconds, openDatabase, ownerExists, write } from "./db";
import { checkEmail } from "./rules/account";
import { classifyHost } from "./rules/hosts";
import { NOSNIFF, serveSite } from "./sites/serve";
import { loadAssets, type Assets } from "./ui/assets";

export type App = {
  config: Config;
  db: Database;
  previewKey: Uint8Array;
  signInLimit: SignInLimit;
  /** Checked against when the email is unknown, so both take as long. */
  dummyHash: string;
  /** The script, the stylesheet and the fonts of the pages. */
  assets: Assets;
};

/** Settings, database, first owner: everything that can fail happens before the port opens. */
async function createApp(env: Env): Promise<App> {
  let config: Config;
  try {
    config = loadConfig(env);
  } catch (e) {
    // On a first start, name the owner settings in the same message.
    if (e instanceof SettingsError && !ownerExists(dataDirOf(env))) {
      throw new SettingsError([...e.problems, ...ownerProblems(env)]);
    }
    throw e;
  }
  const assets = await loadAssets(env.NODE_ENV === "development");
  const db = openDatabase(config.dataDir);
  try {
    if (!hasOwner(db)) await createOwner(db, env);
    db.query("INSERT OR IGNORE INTO settings (key, value) VALUES ('preview_key', ?)").run(randomBytes(32).toString("hex"));
    const key = db.query<{ value: string }, []>("SELECT value FROM settings WHERE key = 'preview_key'").get()!.value;
    return {
      config,
      db,
      previewKey: Buffer.from(key, "hex"),
      signInLimit: new SignInLimit(),
      dummyHash: await Bun.password.hash(randomBytes(32).toString("hex")),
      assets,
    };
  } catch (e) {
    db.close();
    throw e;
  }
}

async function createOwner(db: Database, env: Env): Promise<void> {
  const problems = ownerProblems(env);
  if (problems.length) throw new SettingsError(problems);
  const email = checkEmail(env.OWNER_EMAIL!);
  const hash = await Bun.password.hash(env.OWNER_PASSWORD!);
  write(db, () => {
    if (hasOwner(db) || !email.ok) return;
    db.query("INSERT INTO users (email, password_hash, role, can_prepare, can_publish, created_at) VALUES (?, ?, 'owner', 1, 1, ?)").run(
      email.email,
      hash,
      nowSeconds(),
    );
  });
}

const plain = (status: number, text: string) =>
  new Response(text, { status, headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store", ...NOSNIFF } });

/** Paths for the proxy and the container. Anything forwarded for a visitor carries X-Forwarded-For. */
function internal(app: App, req: Request, url: URL): Response {
  const notFound = plain(404, "Not found");
  if ((req.method !== "GET" && req.method !== "HEAD") || req.headers.has("x-forwarded-for")) return notFound;
  if (url.pathname === "/healthz") {
    app.db.query("SELECT 1").get();
    return plain(200, "ok");
  }
  if (url.pathname === "/internal/tls-allow") {
    const host = classifyHost(url.searchParams.get("domain"), app.config.baseDomain);
    const allowed = host.kind === "admin" || (host.kind === "site" && findSiteByName(app.db, host.name) !== null);
    return allowed ? plain(200, "ok") : notFound;
  }
  return notFound;
}

export async function startServer(env: Env, options: { hostname?: string } = {}) {
  const app = await createApp(env);
  const { config } = app;
  let server: ReturnType<typeof Bun.serve>;
  try {
    server = Bun.serve({
      hostname: options.hostname ?? (config.publicScheme === "http" ? "127.0.0.1" : "0.0.0.0"),
      port: config.port,
      development: false,
      idleTimeout: 60,
      // Far above any upload: past this the connection is cut without a message.
      maxRequestBodySize: 1024 ** 3,
      async fetch(req, srv) {
        // The Host is judged first: with a malformed one, req.url does not parse.
        const host = classifyHost(req.headers.get("host"), config.baseDomain);
        const url = URL.parse(req.url, "http://unknown.invalid");
        if (!url) return plain(404, "Not found");
        if (host.kind === "admin") return handleAdmin(app, req, url, srv.requestIP(req)?.address ?? "");
        if (host.kind === "site") return serveSite(app, req, url, host.name);
        return internal(app, req, url);
      },
      error(e) {
        console.error(e);
        return plain(500, "Something went wrong.");
      },
    });
  } catch (e) {
    app.db.close();
    throw e;
  }
  return {
    port: server.port!,
    config,
    async stop() {
      await server.stop(true);
      app.db.close();
    },
  };
}
