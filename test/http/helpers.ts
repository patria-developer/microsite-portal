import { Database } from "bun:sqlite";
import { expect } from "bun:test";
import { existsSync, readdirSync } from "node:fs";
import { connect } from "node:net";
import { join, relative } from "node:path";
import type { Member, Portal } from "./harness";

export const html = (mark: string) => `<!doctype html><title>${mark}</title><p>${mark}</p>`;

export function form(fields: Record<string, string>, file?: { name: string; body: string | Uint8Array }): FormData {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) f.set(k, v);
  if (file) f.set("file", new File([file.body as string], file.name, { type: "text/html" }));
  return f;
}

export function db<T>(p: Portal, run: (d: Database) => T): T {
  const d = new Database(join(p.dataDir, "portal.db"));
  d.run("PRAGMA busy_timeout = 5000");
  try {
    return run(d);
  } finally {
    d.close();
  }
}
export const all = <T>(p: Portal, sql: string, ...args: (string | number)[]) => db(p, (d) => d.query(sql).all(...args) as T[]);
export const one = <T>(p: Portal, sql: string, ...args: (string | number)[]) => all<T>(p, sql, ...args)[0]!;

export function storedFiles(p: Portal): string[] {
  const root = join(p.dataDir, "sites");
  if (!existsSync(root)) return [];
  return readdirSync(root, { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile())
    .map((e) => relative(root, join(e.parentPath, e.name)).replaceAll("\\", "/"))
    .sort();
}

export function expectFilesToMatchRows(p: Portal) {
  const rows = all<{ path: string }>(p, "SELECT site_id || '/' || id || '.html' AS path FROM versions").map((r) => r.path);
  expect(storedFiles(p)).toEqual(rows.sort());
}

/** Everything a refused request must leave as it was. */
export const snapshot = (p: Portal) => ({
  users: all(p, "SELECT * FROM users ORDER BY id"),
  sites: all(p, "SELECT * FROM sites ORDER BY id"),
  versions: all(p, "SELECT * FROM versions ORDER BY id"),
  settings: all(p, "SELECT * FROM settings ORDER BY key"),
  activity: all(p, "SELECT * FROM activity WHERE action <> 'signed-in' ORDER BY id"),
  files: storedFiles(p),
});

export type Made = { id: number; name: string; v1: number };
let counter = 0;
export const freshName = (stem = "site") => `${stem}-${++counter}`;

export async function createSite(p: Portal, name = freshName(), who: Member = p.owner): Promise<Made> {
  const res = await p.admin("/sites", { cookie: who.cookie, body: form({ title: name, name }, { name: "a.html", body: html(`${name} v1`) }) });
  expect(res.status).toBe(303);
  const id = one<{ id: number }>(p, "SELECT id FROM sites WHERE name = ?", name).id;
  return { id, name, v1: one<{ id: number }>(p, "SELECT id FROM versions WHERE site_id = ?", id).id };
}

export async function addVersion(p: Portal, site: Made, mark = "v2"): Promise<number> {
  const res = await p.admin(`/sites/${site.id}/versions`, {
    cookie: p.owner.cookie,
    body: form({}, { name: "a.html", body: html(`${site.name} ${mark}`) }),
  });
  expect(res.status).toBe(303);
  return one<{ id: number }>(p, "SELECT max(id) AS id FROM versions WHERE site_id = ?", site.id).id;
}

export const act = (p: Portal, path: string, who: { cookie: string } = p.owner) => p.admin(path, { method: "POST", cookie: who.cookie });
export const publish = (p: Portal, site: Made, versionId: number) => act(p, `/sites/${site.id}/versions/${versionId}/publish`);
export async function liveSite(p: Portal, name = freshName("live")): Promise<Made> {
  const site = await createSite(p, name);
  expect((await publish(p, site, site.v1)).status).toBe(303);
  return site;
}

export async function getPage(p: Portal, path: string, who: { cookie: string } = p.owner): Promise<string> {
  const res = await p.admin(path, { cookie: who.cookie });
  expect(res.status).toBe(200);
  // Without the block the script reads, so that no test passes on the data alone.
  return (await res.text()).replace(/<script type="application\/json" id="page-data">[\s\S]*?<\/script>/, "");
}

/** Sends bytes as they are: fetch would tidy the path and the Host first. */
export function raw(port: number, request: string): Promise<{ status: number; body: string }> {
  return new Promise((resolve, reject) => {
    let got = "";
    const socket = connect(port, "127.0.0.1", () => socket.write(request));
    const timer = setTimeout(() => socket.destroy(), 5000);
    socket.on("data", (d) => (got += d.toString("latin1")));
    socket.on("error", reject);
    socket.on("close", () => {
      clearTimeout(timer);
      const cut = got.indexOf("\r\n\r\n");
      resolve({ status: Number(/^HTTP\/1\.[01] (\d{3})/.exec(got)?.[1] ?? 0), body: cut < 0 ? "" : got.slice(cut + 4) });
    });
  });
}
