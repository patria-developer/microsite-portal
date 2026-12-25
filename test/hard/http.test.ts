// Hard cases through the real server. Written from the build brief before the code,
// against the contract of test/http/harness.ts only.
import { Database } from "bun:sqlite";
import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { connect } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { signPreviewToken } from "../../src/rules/previewLink";
import { startPortal, type Member, type Portal, type Req } from "../http/harness";

setDefaultTimeout(60_000);

const MB = 1_048_576;
const NOT_HERE = "There is no site at this address.";
const BAD_LINK = "This preview link is not valid or has expired.";
const NOT_FROM_PORTAL = "This request did not come from the portal.";
const html = (mark: string) => `<!doctype html><html><head><title>${mark}</title></head><body>${mark}</body></html>`;

let p: Portal;
let prepare: Member;
let publish: Member;
let both: Member;
let none: Member;

beforeAll(async () => {
  p = await startPortal();
  prepare = await p.addMember({ canPrepare: true, canPublish: false });
  publish = await p.addMember({ canPrepare: false, canPublish: true });
  both = await p.addMember({ canPrepare: true, canPublish: true });
  none = await p.addMember({ canPrepare: false, canPublish: false });
});
afterAll(async () => {
  await p?.stop();
});

// ---- helpers ----------------------------------------------------------------

function db<T>(run: (d: Database) => T, portal: Portal = p): T {
  const d = new Database(join(portal.dataDir, "portal.db"));
  d.run("PRAGMA busy_timeout = 5000");
  try {
    return run(d);
  } finally {
    d.close();
  }
}
const all = <T>(sql: string, ...args: (string | number)[]) => db((d) => d.query(sql).all(...args) as T[]);
const one = <T>(sql: string, ...args: (string | number)[]) => all<T>(sql, ...args)[0]!;

/** Everything a refused request must leave as it was. Sessions and attempts are not part of it. */
const snapshot = () => ({
  users: all("SELECT id, email, password_hash, role, can_prepare, can_publish FROM users ORDER BY id"),
  sites: all("SELECT * FROM sites ORDER BY id"),
  versions: all("SELECT * FROM versions ORDER BY id"),
  settings: all("SELECT * FROM settings ORDER BY key"),
  activity: all("SELECT * FROM activity WHERE action <> 'signed-in' ORDER BY id"),
  files: storedFiles(),
});

function storedFiles(): string[] {
  const root = join(p.dataDir, "sites");
  if (!existsSync(root)) return [];
  return (readdirSync(root, { recursive: true, withFileTypes: true }) as import("node:fs").Dirent[])
    .filter((e) => e.isFile())
    .map((e) => join(e.parentPath, e.name).slice(root.length + 1).replaceAll("\\", "/"))
    .sort();
}

function expectFilesToMatchRows() {
  const rows = all<{ path: string }>("SELECT site_id || '/' || id || '.html' AS path FROM versions").map((r) => r.path);
  expect(storedFiles()).toEqual(rows.sort());
}

type FileLike = { name: string; body: string | Uint8Array };
function form(fields: Record<string, string>, file?: FileLike): FormData {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) f.set(k, v);
  if (file) f.set("file", new File([file.body as string], file.name, { type: "text/html" }));
  return f;
}
const post = (path: string, who: { cookie: string } | null, body?: Req["body"], more: Req = {}) =>
  p.admin(path, { method: "POST", ...(who ? { cookie: who.cookie } : {}), ...(body === undefined ? {} : { body }), ...more });

let counter = 0;
const freshName = (stem: string) => `${stem}-${++counter}`;

type Site = { id: number; name: string; v1: number };
async function createSite(stem: string, mark = "v1", who: Member = p.owner): Promise<Site> {
  const name = freshName(stem);
  const res = await post("/sites", who, form({ title: stem, name }, { name: "index.html", body: html(`${name} ${mark}`) }));
  expect(res.status).toBe(303);
  const id = Number(/\/sites\/(\d+)$/.exec(res.headers.get("location") ?? "")?.[1]);
  return { id, name, v1: one<{ id: number }>("SELECT id FROM versions WHERE site_id = ?", id).id };
}
async function addVersion(site: Site, mark: string, who: Member = p.owner): Promise<number> {
  const res = await post(`/sites/${site.id}/versions`, who, form({}, { name: "index.html", body: html(`${site.name} ${mark}`) }));
  expect(res.status).toBe(303);
  return one<{ id: number }>("SELECT max(id) AS id FROM versions WHERE site_id = ?", site.id).id;
}
const publishVersion = (site: Site, versionId: number, who: { cookie: string } | null = p.owner) =>
  post(`/sites/${site.id}/versions/${versionId}/publish`, who);
async function liveSite(stem: string): Promise<Site> {
  const site = await createSite(stem);
  expect((await publishVersion(site, site.v1)).status).toBe(303);
  return site;
}
async function publicPage(name: string): Promise<[number, string]> {
  const res = await p.site(name, "/");
  return [res.status, await res.text()];
}
async function previewPath(site: Site, versionId: number, who: Member = p.owner): Promise<string> {
  const res = await post(`/sites/${site.id}/versions/${versionId}/preview-link`, who);
  expect(res.status).toBe(200);
  const found = /https:\/\/([a-z0-9-]+)\.example\.test(\/__preview\/[A-Za-z0-9._-]+)/.exec(await res.text());
  expect(found?.[1]).toBe(site.name);
  return found![2]!;
}
const previewKey = () => new Uint8Array(Buffer.from(one<{ value: string }>("SELECT value FROM settings WHERE key = 'preview_key'").value, "hex"));
const inOneHour = () => Math.floor(Date.now() / 1000) + 3600;

/** Sends bytes as they are: fetch would tidy the path and the Host first. */
function raw(request: string): Promise<{ status: number; body: string }> {
  return new Promise((resolve, reject) => {
    let got = "";
    const socket = connect(p.port, "127.0.0.1", () => socket.write(request));
    const timer = setTimeout(() => socket.destroy(), 5000);
    socket.on("data", (d) => (got += d.toString("latin1")));
    socket.on("error", reject);
    socket.on("close", () => {
      clearTimeout(timer);
      const cut = got.indexOf("\r\n\r\n");
      resolve({ status: Number(/^HTTP\/1\.1 (\d{3})/.exec(got)?.[1] ?? 0), body: cut < 0 ? "" : got.slice(cut + 4) });
    });
  });
}
const internal = (path: string, headers: Record<string, string> = {}) =>
  fetch(`http://127.0.0.1:${p.port}${path}`, { headers, redirect: "manual" });

// ---- cases ------------------------------------------------------------------

describe("requests from other origins", () => {
  const origins: (string | null)[] = [
    null,
    "null",
    "https://festival.example.test",
    "https://example.test",
    "http://portal.example.test",
    "https://portal.example.test:8443",
    "https://portal.example.test/",
    "https://portal.example.test.",
    "HTTPS://PORTAL.EXAMPLE.TEST",
    "https://portal.example.test.evil.example",
    "https://portal.example.test, https://festival.example.test",
  ];

  test("no change gets through with the owner's cookie and any other Origin", async () => {
    const site = await liveSite("origin");
    const v2 = await addVersion(site, "v2");
    const member = await p.addMember({ canPrepare: false, canPublish: false });
    const attacks: [string, Req["body"]?][] = [
      ["/sites", form({ title: "x", name: "planted" }, { name: "a.html", body: html("planted") })],
      [`/sites/${site.id}/versions`, form({}, { name: "a.html", body: html("planted") })],
      [`/sites/${site.id}/versions/${v2}/publish`],
      [`/sites/${site.id}/versions/${v2}/preview-link`],
      [`/sites/${site.id}/offline`],
      [`/sites/${site.id}/online`],
      [`/sites/${site.id}/delete`],
      ["/team", new URLSearchParams({ email: "evil@example.test", password: "0123456789", can_publish: "1" })],
      [`/team/${member.id}`, new URLSearchParams({ can_prepare: "1", can_publish: "1" })],
      [`/team/${member.id}/remove`],
      ["/settings", new URLSearchParams({ max_upload_mb: "50" })],
      ["/account/password", new URLSearchParams({ current_password: p.owner.password, new_password: "0123456789" })],
      ["/logout"],
      ["/no-such-page"],
    ];
    const before = snapshot();
    for (const [path, body] of attacks) {
      for (const origin of origins) {
        const res = await post(path, p.owner, body, { origin });
        expect([path, origin, res.status]).toEqual([path, origin, 403]);
        expect(await res.text()).toContain(NOT_FROM_PORTAL);
      }
    }
    expect(snapshot()).toEqual(before);
    expect((await p.admin("/", { cookie: p.owner.cookie })).status).toBe(200);
  });

  test("another site cannot sign a person in to an account it chose", async () => {
    const body = new URLSearchParams({ email: p.owner.email, password: p.owner.password });
    const res = await p.admin("/login", { method: "POST", body, origin: "https://festival.example.test" });
    expect(res.status).toBe(403);
    expect(res.headers.get("set-cookie")).toBeNull();
  });

  test("the Origin is checked before anything else, also without a session", async () => {
    expect((await post("/sites", null, undefined, { origin: "https://festival.example.test" })).status).toBe(403);
  });

  test("a GET never does the work of a POST", async () => {
    const site = await liveSite("get");
    const v2 = await addVersion(site, "v2");
    const before = snapshot();
    for (const path of [
      `/sites/${site.id}/versions/${v2}/publish`,
      `/sites/${site.id}/versions/${v2}/preview-link`,
      `/sites/${site.id}/offline`,
      `/sites/${site.id}/online`,
      `/team/${none.id}/remove`,
      "/account/password",
      "/logout",
    ]) {
      const res = await p.admin(path, { cookie: p.owner.cookie });
      expect([path, res.status]).toEqual([path, 405]);
    }
    expect((await p.admin(`/sites/${site.id}/delete`, { cookie: p.owner.cookie })).status).toBe(200);
    expect(snapshot()).toEqual(before);
  });
});

describe("cookies and headers", () => {
  test("the session cookie cannot be read by scripts, planted by a site or sent to one", async () => {
    const body = new URLSearchParams({ email: p.owner.email, password: p.owner.password });
    const res = await p.admin("/login", { method: "POST", body });
    expect(res.status).toBe(303);
    expect(res.headers.get("location")).toMatch(/^(https:\/\/portal\.example\.test)?\/$/);
    const cookie = res.headers.get("set-cookie") ?? "";
    expect(cookie).toMatch(/^__Host-portal_session=[^;\s]{40,}/);
    const attributes = cookie.split(";").slice(1).map((s) => s.trim().toLowerCase());
    for (const want of ["secure", "httponly", "samesite=lax", "path=/"]) expect(attributes).toContain(want);
    expect(attributes.some((a) => a.startsWith("domain"))).toBe(false);
  });

  test("admin pages cannot be framed or loaded by a site on a sibling address", async () => {
    for (const cookie of [undefined, p.owner.cookie]) {
      const res = await p.admin(cookie ? "/" : "/login", cookie ? { cookie } : {});
      expect(res.status).toBe(200);
      const csp = res.headers.get("content-security-policy") ?? "";
      for (const want of ["default-src 'self'", "frame-ancestors 'none'", "form-action 'self'", "base-uri 'none'"]) {
        expect(csp).toContain(want);
      }
      expect(csp).not.toContain("unsafe");
      expect(res.headers.get("cross-origin-resource-policy")).toBe("same-origin");
      expect(res.headers.get("referrer-policy")).toBe("same-origin");
      expect(res.headers.get("x-content-type-options")).toBe("nosniff");
      expect(res.headers.get("cache-control")).toBe("no-store");
    }
  });

  test("a site address sets no cookie and knows nothing of the portal session", async () => {
    const site = await liveSite("cookie");
    for (const path of ["/", "/login", "/sites", "/nothing"]) {
      const res = await p.site(site.name, path, { cookie: p.owner.cookie });
      expect(res.headers.get("set-cookie")).toBeNull();
      expect([path, res.status]).toEqual([path, path === "/" ? 200 : 404]);
    }
  });

  test("text people type is shown escaped", async () => {
    const title = `<img src=x onerror=alert(1)>"'&`;
    const name = freshName("escape");
    const file = { name: `"><script>alert(1)</script>.html`, body: html("x") };
    const res = await post("/sites", p.owner, form({ title, name }, file));
    expect(res.status).toBe(303);
    const id = one<{ id: number }>("SELECT id FROM sites WHERE name = ?", name).id;
    for (const path of ["/", `/sites/${id}`, `/sites/${id}/delete`, "/activity", `/?q=${encodeURIComponent(title)}`]) {
      const page = await (await p.admin(path, { cookie: p.owner.cookie })).text();
      expect([path, page.includes("<img src=x"), page.includes("<script>alert")]).toEqual([path, false, false]);
    }
  });
});

describe("preview links", () => {
  test("shows the draft at the site's own address, unlisted and uncached, and nowhere else", async () => {
    const site = await liveSite("preview");
    const other = await liveSite("preview-other");
    const v2 = await addVersion(site, "v2");
    const path = await previewPath(site, v2, prepare);

    const res = await p.site(site.name, path);
    expect(res.status).toBe(200);
    expect(await res.text()).toBe(html(`${site.name} v2`));
    expect(res.headers.get("content-type")).toBe("text/html; charset=utf-8");
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(res.headers.get("x-robots-tag")).toContain("noindex");
    expect(res.headers.get("referrer-policy")).toBe("no-referrer");
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
    expect(await publicPage(site.name)).toEqual([200, html(`${site.name} v1`)]);

    const wrong = await p.site(other.name, path);
    expect([wrong.status, (await wrong.text()).includes(BAD_LINK)]).toEqual([404, true]);
    expect((await p.site("no-such-site", path)).status).toBe(404);
    expect((await p.admin(path, { cookie: p.owner.cookie })).status).toBe(404);
  });

  test("a signature that is right does not help when the link has expired or the version is not there", async () => {
    const site = await liveSite("preview-expired");
    const now = Math.floor(Date.now() / 1000);
    const sign = (versionId: number, expiresAt: number) =>
      `/__preview/${signPreviewToken(previewKey(), { versionId, expiresAt })}`;
    expect((await p.site(site.name, sign(site.v1, inOneHour()))).status).toBe(200);
    for (const path of [sign(site.v1, now - 1), sign(999_999, inOneHour()), "/__preview/", "/__preview", "/__preview/a.b.c"]) {
      const res = await p.site(site.name, path);
      expect([path, res.status]).toEqual([path, 404]);
      expect((await res.text()).includes("v1")).toBe(false);
    }
  });

  test("an old link does not open the next site that takes the name", async () => {
    // The deleted version is the newest one, so a reused row id would hit exactly here.
    const old = await createSite("preview-reuse", "old draft");
    const path = await previewPath(old, old.v1);
    expect((await p.site(old.name, path)).status).toBe(200);
    expect((await post(`/sites/${old.id}/delete`, p.owner)).status).toBe(303);
    expect((await p.site(old.name, path)).status).toBe(404);

    const res = await post("/sites", p.owner, form({ title: "New", name: old.name }, { name: "a.html", body: html("secret new draft") }));
    expect(res.status).toBe(303);
    const again = await p.site(old.name, path);
    expect([again.status, (await again.text()).includes("secret new draft")]).toEqual([404, false]);
  });

  test("only people with the prepare or the publish permission can make one", async () => {
    const site = await createSite("preview-who");
    const path = `/sites/${site.id}/versions/${site.v1}/preview-link`;
    const statuses: Record<string, number> = {};
    for (const [who, m] of Object.entries({ anonymous: null, none, prepare, publish, both, owner: p.owner })) {
      statuses[who] = (await post(path, m)).status;
    }
    expect(statuses).toEqual({ anonymous: 303, none: 403, prepare: 200, publish: 200, both: 200, owner: 200 });
  });

  test("still works while the site is offline", async () => {
    const site = await liveSite("preview-offline");
    const path = await previewPath(site, site.v1);
    expect((await post(`/sites/${site.id}/offline`, p.owner)).status).toBe(303);
    expect((await p.site(site.name, path)).status).toBe(200);
    expect((await p.site(site.name, "/")).status).toBe(404);
  });
});

describe("refused uploads leave everything as it was", () => {
  const multipart = (part: string) => ({
    body: `--B\r\n${part}\r\n--B--\r\n`,
    headers: { "content-type": "multipart/form-data; boundary=B" },
  });
  /** A body without a Content-Length, so only counting can stop it. */
  const endless = (mb: number): Req => {
    const chunk = new Uint8Array(65_536).fill(97);
    let left = mb * 16;
    return {
      headers: { "content-type": "multipart/form-data; boundary=B" },
      body: new ReadableStream<Uint8Array>({
        start(c) {
          c.enqueue(new TextEncoder().encode('--B\r\nContent-Disposition: form-data; name="file"; filename="a.html"\r\n\r\n<html>'));
        },
        pull(c) {
          if (left-- > 0) return c.enqueue(chunk);
          c.enqueue(new TextEncoder().encode("\r\n--B--\r\n"));
          c.close();
        },
      }),
    };
  };
  const big = (n: number) => {
    const b = new Uint8Array(n).fill(97);
    b.set(new TextEncoder().encode("<html>"));
    return b;
  };

  test("every bad file gets its message with 422 or 400, on a live site and on a new one", async () => {
    const site = await liveSite("upload");
    const cases: [string, Req, number, string][] = [
      ["not an html name", { body: form({}, { name: "a.pdf", body: html("x") }) }, 422, "is not an .html file."],
      ["empty", { body: form({}, { name: "a.html", body: "" }) }, 422, "This file is empty."],
      ["zip", { body: form({}, { name: "a.html", body: new Uint8Array([0x50, 0x4b, 3, 4, 0, 0]) }) }, 422, "does not look like an HTML file."],
      ["windows-1252", { body: form({}, { name: "a.html", body: new Uint8Array([60, 104, 116, 109, 108, 62, 0xe9]) }) }, 422, "not saved as UTF-8"],
      ["plain text", { body: form({}, { name: "a.html", body: "hello" }) }, 422, "Upload a complete HTML page."],
      ["one byte over", { body: form({}, { name: "a.html", body: big(5 * MB + 1) }) }, 422, "larger than the limit of 5 MB"],
      ["far over, size announced", { body: form({}, { name: "a.html", body: big(60 * MB) }) }, 422, "larger than the limit of 5 MB"],
      ["far over, size not announced", endless(60), 422, "larger than the limit of 5 MB"],
      ["no file field", { body: form({ other: "x" }) }, 422, "Choose an HTML file to upload."],
      ["a text field called file", { body: form({ file: html("x") }) }, 422, "Choose an HTML file to upload."],
      ["nothing chosen, as browsers send it", multipart('Content-Disposition: form-data; name="file"; filename=""\r\nContent-Type: application/octet-stream\r\n\r\n'), 422, "Choose an HTML file to upload."],
      ["a broken form", { body: "garbage", headers: { "content-type": "multipart/form-data; boundary=B" } }, 400, "could not read this form"],
      ["json", { body: "{}", headers: { "content-type": "application/json" } }, 400, "could not read this form"],
      ["no body", {}, 400, "could not read this form"],
    ];
    const before = snapshot();
    for (const [what, req, status, message] of cases) {
      const res = await post(`/sites/${site.id}/versions`, prepare, undefined, req);
      expect([what, res.status]).toEqual([what, status]);
      expect([what, await res.text()]).toEqual([what, expect.stringContaining(message)]);
    }
    expect(snapshot()).toEqual(before);
    expect(await publicPage(site.name)).toEqual([200, html(`${site.name} v1`)]);
  });

  test("a refused new site leaves its name free, and every problem is shown at once", async () => {
    const before = snapshot();
    const res = await post("/sites", prepare, form({ title: "", name: "www" }, { name: "a.pdf", body: "x" }));
    expect(res.status).toBe(422);
    const page = await res.text();
    for (const message of ["Enter a title of 1 to 100 characters.", "is reserved.", "is not an .html file."]) expect(page).toContain(message);
    expect(snapshot()).toEqual(before);
  });

  test("a new limit counts from the next upload and leaves larger live versions alone", async () => {
    const name = freshName("limit");
    const twoMb = { name: "a.html", body: big(2 * MB) };
    expect((await post("/sites", p.owner, form({ title: "Limit", name }, twoMb))).status).toBe(303);
    const { id } = one<{ id: number }>("SELECT id FROM sites WHERE name = ?", name);
    const v1 = one<{ id: number }>("SELECT id FROM versions WHERE site_id = ?", id).id;
    await publishVersion({ id, name, v1 }, v1);
    try {
      expect((await post("/settings", p.owner, new URLSearchParams({ max_upload_mb: "1" }))).status).toBe(303);
      const refused = await post(`/sites/${id}/versions`, p.owner, form({}, twoMb));
      expect([refused.status, await refused.text()]).toEqual([422, expect.stringContaining("larger than the limit of 1 MB")]);
      const served = await p.site(name, "/");
      expect([served.status, (await served.arrayBuffer()).byteLength]).toEqual([200, 2 * MB]);
      for (const bad of ["0", "51", "1.5", "", "abc"]) {
        const res = await post("/settings", p.owner, new URLSearchParams({ max_upload_mb: bad }));
        expect([bad, res.status]).toEqual([bad, 422]);
      }
      expect(one<{ value: string }>("SELECT value FROM settings WHERE key = 'max_upload_bytes'").value).toBe(String(MB) as never);
    } finally {
      expect((await post("/settings", p.owner, new URLSearchParams({ max_upload_mb: "5" }))).status).toBe(303);
    }
  });

  test("the uploaded name never reaches the disk", async () => {
    const site = await createSite("filename");
    for (const name of ["../../../evil.html", "..\\..\\evil.html", "C:\\evil.html", `${"n".repeat(500)}.html`, "a\u202Elmth.html"]) {
      const res = await post(`/sites/${site.id}/versions`, prepare, form({}, { name, body: html("x") }));
      expect([name, res.status]).toEqual([name, 303]);
    }
    expect(storedFiles().every((f) => /^\d+\/\d+\.html$/.test(f))).toBe(true);
    expect(one<{ n: number }>("SELECT max(length(file_name)) AS n FROM versions").n).toBeLessThanOrEqual(200);
    expectFilesToMatchRows();
  });
});

describe("a version file that cannot be written", () => {
  test("a new version: no row, no leftover file, the live version stays, the next upload works", async () => {
    const site = await liveSite("blocked");
    const nextId = one<{ seq: number }>("SELECT seq FROM sqlite_sequence WHERE name = 'versions'").seq + 1;
    const blocker = join(p.dataDir, "sites", String(site.id), `${nextId}.html`);
    mkdirSync(blocker);
    const before = snapshot();
    const res = await post(`/sites/${site.id}/versions`, p.owner, form({}, { name: "a.html", body: html("never") }));
    const page = await res.text();
    expect([res.status, page.includes("Nothing was changed."), page.includes(p.dataDir)]).toEqual([500, true, false]);
    expect(snapshot()).toEqual(before);
    expect(await publicPage(site.name)).toEqual([200, html(`${site.name} v1`)]);

    rmSync(blocker, { recursive: true, force: true });
    await addVersion(site, "v2");
    expect(all<{ number: number }>("SELECT number FROM versions WHERE site_id = ? ORDER BY number", site.id).map((r) => r.number)).toEqual([1, 2]);
    expectFilesToMatchRows();
  });

  test("a new site: nothing is created and the name stays free", async () => {
    const nextId = one<{ seq: number }>("SELECT seq FROM sqlite_sequence WHERE name = 'sites'").seq + 1;
    const blocker = join(p.dataDir, "sites", String(nextId));
    const name = freshName("blocked-site");
    const before = snapshot();
    writeFileSync(blocker, "in the way");
    const send = () => post("/sites", p.owner, form({ title: "Blocked", name }, { name: "a.html", body: html("x") }));
    expect((await send()).status).toBe(500);
    rmSync(blocker, { force: true });
    expect(snapshot()).toEqual(before);
    expect((await send()).status).toBe(303);
    expectFilesToMatchRows();
  });
});

describe("publish and restore", () => {
  test("each actor: who can switch the live version, and what the log says", async () => {
    const expected = { anonymous: 303, none: 403, prepare: 403, publish: 303, both: 303, owner: 303 };
    const allowed = ["publish", "both", "owner"];
    const actors: Record<string, Member | null> = { anonymous: null, none, prepare, publish, both, owner: p.owner };
    for (const [who, status] of Object.entries(expected)) {
      const member = actors[who]!;
      const site = await liveSite(`pub-${who}`);
      const v2 = await addVersion(site, "v2");
      const log = () =>
        all<{ action: string; actor_email: string }>(
          "SELECT action, actor_email FROM activity WHERE site_id = ? AND action IN ('published','restored') ORDER BY id",
          site.id,
        ).slice(1);

      const res = await publishVersion(site, v2, member);
      expect([who, res.status]).toEqual([who, status]);
      if (who === "anonymous") expect(res.headers.get("location")).toMatch(/\/login$/);
      if (!allowed.includes(who)) {
        expect(await publicPage(site.name)).toEqual([200, html(`${site.name} v1`)]);
        expect(log()).toEqual([]);
        await publishVersion(site, v2);
        expect([who, (await publishVersion(site, site.v1, member)).status]).toEqual([who, status]);
        expect(await publicPage(site.name)).toEqual([200, html(`${site.name} v2`)]);
        continue;
      }
      expect(await publicPage(site.name)).toEqual([200, html(`${site.name} v2`)]);
      expect((await publishVersion(site, v2, member)).status).toBe(303); // pressed twice
      expect((await publishVersion(site, site.v1, member)).status).toBe(303);
      expect(await publicPage(site.name)).toEqual([200, html(`${site.name} v1`)]);
      expect((await publishVersion(site, v2, member)).status).toBe(303); // it was live before, so this restores it
      expect(log()).toEqual([
        { action: "published", actor_email: member!.email },
        { action: "restored", actor_email: member!.email },
        { action: "restored", actor_email: member!.email },
      ]);
    }
  });

  test("a version of another site, or an id that is not one, is not found", async () => {
    const site = await liveSite("pub-ids");
    const other = await liveSite("pub-ids-other");
    const before = snapshot();
    for (const id of [other.v1, 0, -1, "1.5", "abc", "1e3", `0${site.v1}`, "9".repeat(30), "%31", " 1"]) {
      const res = await post(`/sites/${site.id}/versions/${encodeURI(String(id))}/publish`, p.owner);
      expect([id, res.status]).toEqual([id, 404]);
    }
    expect((await post(`/sites/999999/versions/${site.v1}/publish`, p.owner)).status).toBe(404);
    expect(snapshot()).toEqual(before);
  });

  test("publishing an offline site does not bring it back", async () => {
    const site = await liveSite("pub-offline");
    const v2 = await addVersion(site, "v2");
    await post(`/sites/${site.id}/offline`, p.owner);
    expect((await publishVersion(site, v2, both)).status).toBe(303);
    expect((await publicPage(site.name))[0]).toBe(404);
    await post(`/sites/${site.id}/online`, p.owner);
    expect(await publicPage(site.name)).toEqual([200, html(`${site.name} v2`)]);
  });

  test("while versions are switched, every visitor gets one whole version", async () => {
    const site = await liveSite("pub-race");
    const v2 = await addVersion(site, "v2");
    const seen = new Set<string>();
    let switching = true;
    const visitors = Array.from({ length: 8 }, async () => {
      while (switching) seen.add(JSON.stringify(await publicPage(site.name)));
    });
    for (let i = 0; i < 20; i++) await publishVersion(site, i % 2 === 0 ? v2 : site.v1);
    switching = false;
    await Promise.all(visitors);
    expect([...seen].sort()).toEqual([
      JSON.stringify([200, html(`${site.name} v1`)]),
      JSON.stringify([200, html(`${site.name} v2`)]),
    ]);
  });
});

describe("offline and deleted sites", () => {
  test("only the owner can take a site offline, bring it back or delete it", async () => {
    const site = await liveSite("owner-only");
    const before = snapshot();
    for (const m of [none, prepare, publish, both]) {
      for (const action of ["offline", "online", "delete"]) {
        const res = await post(`/sites/${site.id}/${action}`, m);
        expect([m.email, action, res.status]).toEqual([m.email, action, 403]);
        expect(await res.text()).toContain("Only the portal owner can do this.");
      }
      for (const path of ["/team", "/settings", `/sites/${site.id}/delete`]) {
        expect([m.email, path, (await p.admin(path, { cookie: m.cookie })).status]).toEqual([m.email, path, 403]);
      }
    }
    expect(snapshot()).toEqual(before);
  });

  test("unknown, unpublished and offline look the same, and none of them is cached", async () => {
    const unpublished = await createSite("gone-draft");
    const offline = await liveSite("gone-offline");
    await post(`/sites/${offline.id}/offline`, p.owner);
    const answers: string[] = [];
    for (const name of ["never-made", unpublished.name, offline.name]) {
      const res = await p.site(name, "/");
      const body = await res.text();
      expect([name, res.status, body.includes(NOT_HERE)]).toEqual([name, 404, true]);
      expect(res.headers.get("cache-control")).toBe("no-store");
      answers.push(body.replaceAll(name, ""));
    }
    expect(new Set(answers).size).toBe(1);
  });

  test("a deleted site is gone, its name is free, and the next site inherits nothing", async () => {
    const old = await liveSite("reuse");
    await addVersion(old, "v2");
    const etag = (await p.site(old.name, "/")).headers.get("etag")!;
    expect((await post(`/sites/${old.id}/delete`, p.owner)).status).toBe(303);
    expect((await publicPage(old.name))[0]).toBe(404);
    expect(existsSync(join(p.dataDir, "sites", String(old.id)))).toBe(false);
    expect((await p.admin(`/sites/${old.id}`, { cookie: p.owner.cookie })).status).toBe(404);
    expect((await publishVersion(old, old.v1)).status).toBe(404);
    expectFilesToMatchRows();

    const body = form({ title: "Second life", name: old.name }, { name: "a.html", body: html("second") });
    expect((await post("/sites", prepare, body)).status).toBe(303);
    const next = one<{ id: number }>("SELECT id FROM sites WHERE name = ?", old.name);
    expect(next.id).toBeGreaterThan(old.id);
    expect((await publicPage(old.name))[0]).toBe(404);
    const rows = all<{ action: string }>("SELECT action FROM activity WHERE site_id = ? ORDER BY id", next.id);
    expect(rows.map((r) => r.action)).toEqual(["site-created"]);

    const v1 = one<{ id: number }>("SELECT id FROM versions WHERE site_id = ?", next.id).id;
    await publishVersion({ id: next.id, name: old.name, v1 }, v1);
    const res = await p.site(old.name, "/", { headers: { "if-none-match": etag } });
    expect([res.status, await res.text()]).toEqual([200, html("second")]);
  });

  test("a site that did not change answers 304, a HEAD has no body", async () => {
    const site = await liveSite("etag");
    const first = await p.site(site.name, "/");
    const etag = first.headers.get("etag")!;
    expect(first.headers.get("cache-control")).toBe("no-cache");
    expect((await p.site(site.name, "/", { headers: { "if-none-match": etag } })).status).toBe(304);
    const head = await p.site(site.name, "/index.html", { method: "HEAD" });
    expect([head.status, head.headers.get("etag"), await head.text()]).toEqual([200, etag, ""]);
  });

  test("a version file that went missing is a 404 that says nothing about the disk", async () => {
    const site = await liveSite("lost-file");
    const path = await previewPath(site, site.v1);
    const file = join(p.dataDir, "sites", String(site.id), `${site.v1}.html`);
    const content = readFileSync(file);
    rmSync(file);
    try {
      for (const url of ["/", path]) {
        const res = await p.site(site.name, url);
        const body = await res.text();
        expect([url, res.status, body.includes(".html") || body.includes(p.dataDir)]).toEqual([url, 404, false]);
      }
    } finally {
      writeFileSync(file, content);
    }
  });
});

describe("two people at once", () => {
  test("ten uploads to one site get ten numbers and ten files", async () => {
    const site = await createSite("parallel");
    const sent = await Promise.all(
      Array.from({ length: 10 }, (_, i) =>
        post(`/sites/${site.id}/versions`, i % 2 ? prepare : both, form({}, { name: "a.html", body: html(`p${i}`) })),
      ),
    );
    expect(sent.map((r) => r.status)).toEqual(Array(10).fill(303));
    const numbers = all<{ number: number }>("SELECT number FROM versions WHERE site_id = ? ORDER BY number", site.id);
    expect(numbers.map((r) => r.number)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
    expectFilesToMatchRows();
  });

  test("the same new name: one site, and the others are told it is taken", async () => {
    const name = freshName("same");
    const sent = await Promise.all(
      Array.from({ length: 5 }, () => post("/sites", prepare, form({ title: "Same", name }, { name: "a.html", body: html("x") }))),
    );
    const done = sent.filter((r) => r.status === 303);
    const refused = sent.filter((r) => r.status === 422);
    expect([done.length, refused.length]).toEqual([1, 4]);
    for (const r of refused) expect(await r.text()).toContain("is already used by another site.");
    expect(all("SELECT id FROM sites WHERE name = ?", name)).toHaveLength(1);
    expectFilesToMatchRows();
  });

  test("the same empty name: every site gets its own", async () => {
    const title = `Open day ${freshName("t")}`;
    const sent = await Promise.all(
      Array.from({ length: 4 }, () => post("/sites", prepare, form({ title, name: "  " }, { name: "a.html", body: html("x") }))),
    );
    expect(sent.map((r) => r.status)).toEqual([303, 303, 303, 303]);
    expect(new Set(all<{ name: string }>("SELECT name FROM sites WHERE title = ?", title).map((r) => r.name)).size).toBe(4);
  });
});

describe("certificates and internal paths", () => {
  test("only the admin host and names that exist get a certificate", async () => {
    const online = await liveSite("cert");
    const offline = await liveSite("cert-offline");
    await post(`/sites/${offline.id}/offline`, p.owner);
    const deleted = await createSite("cert-deleted");
    await post(`/sites/${deleted.id}/delete`, p.owner);
    const asked: [string, number][] = [
      ["?domain=portal.example.test", 200],
      [`?domain=${online.name}.example.test`, 200],
      [`?domain=${offline.name}.example.test`, 200],
      [`?domain=${deleted.name}.example.test`, 404],
      ["?domain=no-such-site.example.test", 404],
      ["?domain=www.example.test", 404],
      ["?domain=example.test", 404],
      [`?domain=a.${online.name}.example.test`, 404],
      [`?domain=${online.name}.example.test.evil.example`, 404],
      ["?domain=evil.example", 404],
      ["?domain=*.example.test", 404],
      ["?domain=127.0.0.1", 404],
      ["?domain=", 404],
      ["", 404],
      [`?domain=${"a".repeat(3000)}`, 404],
    ];
    for (const [query, status] of asked) {
      expect([query, (await internal(`/internal/tls-allow${query}`)).status]).toEqual([query, status]);
    }
  });

  test("the internal paths do not answer from outside", async () => {
    const site = await liveSite("internal");
    const query = `/internal/tls-allow?domain=${site.name}.example.test`;
    expect((await internal("/healthz")).status).toBe(200);
    // Caddy adds X-Forwarded-For to everything it forwards; a visitor can still choose the Host.
    for (const path of [query, "/healthz"]) {
      expect([path, (await internal(path, { "x-forwarded-for": "203.0.113.9" })).status]).toEqual([path, 404]);
      expect([path, (await internal(path, { host: "app:4400", "x-forwarded-for": "203.0.113.9" })).status]).toEqual([path, 404]);
      expect([path, (await p.site(site.name, path)).status]).toEqual([path, 404]);
      expect([path, (await p.admin(path)).status]).toEqual([path, 404]);
    }
  });
});

describe("hosts and paths sent as they are", () => {
  test("no Host makes the server fail or guess", async () => {
    for (const host of [
      "", " ", "a b.example.test", "x@portal.example.test", "portal.example.test/login", "portal.example.test:99999",
      "portal.example.test:443:1", "é.example.test", "example.test", "evil.example", "a.b.example.test", "127.0.0.1", "a".repeat(300), "xn--.example.test",
      "portal.example.test\r\nHost: evil.example",
    ]) {
      for (const path of ["/", "/login", "/healthz"]) {
        if (path === "/healthz" && host === "127.0.0.1") continue;
        const got = await raw(`GET ${path} HTTP/1.1\r\nHost: ${host}\r\nX-Forwarded-For: 203.0.113.9\r\nConnection: close\r\n\r\n`);
        expect([host, path, [400, 404].includes(got.status)]).toEqual([host, path, true]);
      }
    }
    const old = await raw("GET / HTTP/1.0\r\n\r\n");
    expect([400, 404]).toContain(old.status);
  });

  test("no path on a site address reaches a file", async () => {
    const site = await liveSite("paths");
    const paths = [
      "/../portal.db", "/../../portal.db", "/%2e%2e/portal.db", "/..%2f..%2fportal.db", "/..%5c..%5cportal.db", "/a\\..\\..\\portal.db",
      "/portal.db", "/sites", `/${site.id}/${site.v1}.html`, `/sites/${site.id}/${site.v1}.html`, `/${site.v1}.html`,
      "/__preview/../../portal.db", "/__preview/%2e%2e%2f%2e%2e%2fportal.db", "//", "//index.html", "/index.html/", "/INDEX.HTML",
      "/%69ndex.html", "/%00", "/%zz", `/${"a".repeat(5000)}`,
    ];
    for (const path of paths) {
      const got = await raw(`GET ${path} HTTP/1.1\r\nHost: ${site.name}.example.test\r\nConnection: close\r\n\r\n`);
      expect([path.slice(0, 60), got.status]).toEqual([path.slice(0, 60), 404]);
      expect(got.body.includes("SQLite format") || got.body.includes(`${site.name} v1`)).toBe(false);
    }
    expect((await p.site(site.name, "/?utm_source=x&a=%zz")).status).toBe(200);
    for (const method of ["POST", "PUT", "DELETE", "OPTIONS"]) {
      expect([method, (await p.site(site.name, "/", { method })).status]).toEqual([method, 405]);
    }
  });
});

describe("signing in", () => {
  const tryIn = (email: string, password: string, from: string) =>
    p.admin("/login", {
      method: "POST",
      body: new URLSearchParams({ email, password }),
      headers: { "x-forwarded-for": from },
    });

  test("thirty wrong passwords at once still get only ten tries, then the right one waits too", async () => {
    const sent = await Promise.all(Array.from({ length: 30 }, (_, i) => tryIn(p.owner.email, `wrong-password-${i}`, "198.51.100.1")));
    const statuses = sent.map((r) => r.status);
    expect([statuses.filter((s) => s === 401).length, statuses.filter((s) => s === 429).length]).toEqual([10, 20]);
    const blocked = await tryIn(p.owner.email, p.owner.password, "198.51.100.1");
    expect([blocked.status, blocked.headers.get("set-cookie")]).toEqual([429, null]);
    expect(await blocked.text()).toContain("Too many failed sign-ins. Try again in 15 minutes.");
    expect((await tryIn(p.owner.email, p.owner.password, "198.51.100.2")).status).toBe(303);
  });

  test("signing in with an own account does not buy more guesses", async () => {
    const from = "198.51.100.3";
    for (let i = 0; i < 9; i++) expect((await tryIn(p.owner.email, `wrong-password-${i}`, from)).status).toBe(401);
    expect((await tryIn(none.email, none.password, from)).status).toBe(303);
    expect((await tryIn(p.owner.email, "wrong-password-9", from)).status).toBe(401);
    expect((await tryIn(p.owner.email, "wrong-password-10", from)).status).toBe(429);
  });

  test("only the address the proxy added counts", async () => {
    for (let i = 0; i < 10; i++) await tryIn(p.owner.email, `wrong-password-${i}`, `10.0.0.${i}, 198.51.100.4`);
    expect((await tryIn(p.owner.email, "wrong-password-x", "10.9.9.9, 198.51.100.4")).status).toBe(429);
  });

  test("an unknown email and a wrong password get the same page", async () => {
    const page = async (email: string) => {
      const res = await tryIn(email, "wrong-password", "198.51.100.5");
      return [res.status, (await res.text()).replaceAll(email, "")];
    };
    expect(await page("nobody@example.test")).toEqual(await page(p.owner.email));
  });
});

describe("accounts and sessions", () => {
  test("a removed member is out at the next click, a taken permission counts at once", async () => {
    const m = await p.addMember({ canPrepare: true, canPublish: false });
    expect((await p.admin("/sites/new", { cookie: m.cookie })).status).toBe(200);
    expect((await post(`/team/${m.id}`, p.owner, new URLSearchParams({ can_publish: "1" }))).status).toBe(303);
    expect((await p.admin("/sites/new", { cookie: m.cookie })).status).toBe(403);
    expect((await post(`/team/${m.id}/remove`, p.owner)).status).toBe(303);
    const res = await p.admin("/", { cookie: m.cookie });
    expect([res.status, res.headers.get("location")]).toEqual([303, expect.stringMatching(/\/login$/)]);
    expect((await post("/sites", m, form({ title: "x", name: "x" }, { name: "a.html", body: html("x") }))).status).toBe(303);
    expect(all("SELECT id FROM sites WHERE name = 'x'")).toEqual([]);
  });

  test("an expired or made-up session is no session", async () => {
    const m = await p.addMember({ canPrepare: false, canPublish: false });
    db((d) => d.query("UPDATE sessions SET expires_at = ? WHERE user_id = ?").run(Math.floor(Date.now() / 1000) - 1, m.id));
    expect((await p.admin("/", { cookie: m.cookie })).status).toBe(303);
    expect((await p.admin("/", { cookie: `__Host-portal_session=${"A".repeat(43)}` })).status).toBe(303);
    expect((await p.admin("/", { cookie: p.owner.cookie.replace("__Host-", "") })).status).toBe(303);
  });

  test("the cookie's value is not in the database", () => {
    const token = p.owner.cookie.split("=")[1]!;
    expect(readFileSync(join(p.dataDir, "portal.db")).includes(token)).toBe(false);
  });

  test("a new password ends the other sessions and keeps this one", async () => {
    const m = await p.addMember({ canPrepare: false, canPublish: false });
    const second = await p.signIn(m.email, m.password);
    const change = (current_password: string, new_password: string) =>
      post("/account/password", m, new URLSearchParams({ current_password, new_password }));
    expect((await change("not-my-password", "a new long password")).status).toBe(422);
    expect((await change(m.password, "short")).status).toBe(422);
    expect((await p.admin("/", { cookie: second })).status).toBe(200);
    expect((await change(m.password, "a new long password")).status).toBe(303);
    expect((await p.admin("/", { cookie: second })).status).toBe(303);
    expect((await p.admin("/", { cookie: m.cookie })).status).toBe(200);
    await p.signIn(m.email, "a new long password");
  });

  test("the team page cannot touch the owner or make a second one", async () => {
    const before = snapshot();
    expect((await post(`/team/${p.owner.id}/remove`, p.owner)).status).toBe(422);
    expect((await post(`/team/${p.owner.id}`, p.owner, new URLSearchParams({ can_prepare: "1" }))).status).toBe(422);
    const twice = new URLSearchParams({ email: prepare.email.toUpperCase(), password: "0123456789" });
    expect((await post("/team", p.owner, twice)).status).toBe(422);
    expect((await post("/team", p.owner, new URLSearchParams({ email: "no-at-sign", password: "0123456789" }))).status).toBe(422);
    expect((await post("/team", p.owner, new URLSearchParams({ email: "short@example.test", password: "123456789" }))).status).toBe(422);
    expect(snapshot()).toEqual(before);
    const sneaky = new URLSearchParams({ email: "sneaky@example.test", password: "0123456789", role: "owner" });
    expect((await post("/team", p.owner, sneaky)).status).toBe(303);
    expect(one<{ role: string }>("SELECT role FROM users WHERE email = 'sneaky@example.test'").role).toBe("member");
  });
});

describe("starting", () => {
  const dir = () => mkdtempSync(join(tmpdir(), "portal-hard-"));
  const failure = async (env: Record<string, string>): Promise<string> => {
    const dataDir = dir();
    try {
      const started = await startPortal({ env, dataDir });
      await started.stop();
      return "it started";
    } catch (e) {
      return e instanceof Error ? e.message : String(e);
    } finally {
      rmSync(dataDir, { recursive: true, force: true });
    }
  };

  test("bad settings stop the start and are all named at once", async () => {
    const message = await failure({ BASE_DOMAIN: "https://example.test", PUBLIC_SCHEME: "ftp", PORT: "abc" });
    for (const name of ["BASE_DOMAIN", "PUBLIC_SCHEME", "PORT"]) expect(message).toContain(name);
    for (const BASE_DOMAIN of ["", "*.example.test", "example.test:443", "example.test/", "example", "10.0.0.1", "exa mple.test", "bücher.example", ".example.test", "a..test"]) {
      expect([BASE_DOMAIN, await failure({ BASE_DOMAIN })]).toEqual([BASE_DOMAIN, expect.stringContaining("BASE_DOMAIN")]);
    }
  });

  test("no usable owner account stops the start", async () => {
    expect(await failure({ OWNER_EMAIL: "" })).toContain("OWNER_EMAIL");
    expect(await failure({ OWNER_EMAIL: "not-an-email" })).toContain("OWNER_EMAIL");
    expect(await failure({ OWNER_PASSWORD: "" })).toContain("OWNER_PASSWORD");
    expect(await failure({ OWNER_PASSWORD: "short" })).toContain("OWNER_PASSWORD");
  });

  test("a restart keeps sites, sessions and the owner's password", async () => {
    const dataDir = dir();
    try {
      const first = await startPortal({ dataDir });
      const body = form({ title: "Kept", name: "kept" }, { name: "a.html", body: html("kept") });
      expect((await first.admin("/sites", { method: "POST", cookie: first.owner.cookie, body })).status).toBe(303);
      expect((await first.admin("/sites/1/versions/1/publish", { method: "POST", cookie: first.owner.cookie })).status).toBe(303);
      const { email, password, cookie } = first.owner;
      await first.stop();
      expect(existsSync(join(dataDir, "portal.db"))).toBe(true);

      const second = await startPortal({ dataDir });
      try {
        expect((await second.site("kept", "/")).status).toBe(200);
        expect((await second.admin("/", { cookie })).status).toBe(200);
        await second.signIn(email, password);
        expect(db((d) => d.query("SELECT count(*) AS n FROM users").get() as { n: number }, second).n).toBe(1);
      } finally {
        await second.stop();
      }
    } finally {
      rmSync(dataDir, { recursive: true, force: true });
    }
  });

  test("a database from a newer version is left alone", async () => {
    const dataDir = dir();
    try {
      const d = new Database(join(dataDir, "portal.db"));
      d.run("PRAGMA user_version = 9999");
      d.close();
      await expect(startPortal({ dataDir })).rejects.toThrow(/newer/i);
      const after = new Database(join(dataDir, "portal.db"));
      const tables = after.query("SELECT name FROM sqlite_schema").all();
      after.close();
      expect(tables).toEqual([]);
    } finally {
      rmSync(dataDir, { recursive: true, force: true });
    }
  });
});

test("at the end, every version row has its file and every file its row", () => {
  expect(all("SELECT id FROM versions").length).toBeGreaterThan(20);
  expectFilesToMatchRows();
});
