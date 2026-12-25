// Hard cases for the pages, through the real server. Written from the build brief before the code,
// against the contract of test/http/harness.ts, the route table, and the few names the brief fixes:
// the ids "root" and "page-data", the four asset paths, the cookie "portal_theme" and the page "/kit".
import { Database } from "bun:sqlite";
import { afterAll, beforeAll, describe, expect, setDefaultTimeout, spyOn, test } from "bun:test";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { connect } from "node:net";
import { join, resolve } from "node:path";
import { routes } from "../../src/admin/routes";
import { startPortal, type Member, type Portal, type Req } from "../http/harness";

setDefaultTimeout(60_000);

const ROOT = resolve(import.meta.dir, "../..");
const SCRIPT = "/assets/app.js";
const STYLESHEET = "/assets/app.css";
const FONTS = ["/assets/archivo-latin.woff2", "/assets/archivo-latin-ext.woff2"];
const ASSETS: [path: string, type: RegExp][] = [
  [SCRIPT, /^(text|application)\/javascript(;\s*charset=utf-8)?$/i],
  [STYLESHEET, /^text\/css;\s*charset=utf-8$/i],
  ...FONTS.map((f): [string, RegExp] => [f, /^font\/woff2$/]),
];
const html = (mark: string) => `<!doctype html><html><head><title>${mark}</title></head><body>${mark}</body></html>`;

let p: Portal;
let prepare: Member;
let publish: Member;
let both: Member;
let none: Member;
let actors: Record<string, Member | null>;

beforeAll(async () => {
  p = await startPortal();
  prepare = await p.addMember({ canPrepare: true, canPublish: false });
  publish = await p.addMember({ canPrepare: false, canPublish: true });
  both = await p.addMember({ canPrepare: true, canPublish: true });
  none = await p.addMember({ canPrepare: false, canPublish: false });
  actors = { anonymous: null, none, prepare, publish, both, owner: p.owner };
});
afterAll(async () => {
  await p?.stop();
});

// ---- helpers ----------------------------------------------------------------

function all<T>(sql: string, ...args: (string | number)[]): T[] {
  const d = new Database(join(p.dataDir, "portal.db"));
  d.run("PRAGMA busy_timeout = 5000");
  try {
    return d.query(sql).all(...args) as T[];
  } finally {
    d.close();
  }
}
const one = <T>(sql: string, ...args: (string | number)[]) => all<T>(sql, ...args)[0]!;

function form(fields: Record<string, string>, file?: { name: string; body: string }): FormData {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) f.set(k, v);
  if (file) f.set("file", new File([file.body], file.name, { type: "text/html" }));
  return f;
}
const get = (path: string, who: { cookie: string } | null = p.owner, more: Req = {}) =>
  p.admin(path, { ...(who ? { cookie: who.cookie } : {}), ...more });
const post = (path: string, who: { cookie: string } | null, body?: Req["body"], more: Req = {}) =>
  p.admin(path, { method: "POST", ...(who ? { cookie: who.cookie } : {}), ...(body === undefined ? {} : { body }), ...more });

let counter = 0;
const freshName = (stem: string) => `${stem}-${++counter}`;
type Site = { id: number; name: string; title: string; v1: number };

async function createSite(name: string, title = name, fileName = "index.html"): Promise<Site> {
  const res = await post("/sites", p.owner, form({ title, name }, { name: fileName, body: html(name) }));
  expect(res.status).toBe(303);
  const { id } = one<{ id: number }>("SELECT id FROM sites WHERE name = ?", name);
  return { id, name, title, v1: one<{ id: number }>("SELECT id FROM versions WHERE site_id = ?", id).id };
}
async function addVersion(site: Site, mark: string): Promise<number> {
  const res = await post(`/sites/${site.id}/versions`, p.owner, form({}, { name: "index.html", body: html(`${site.name} ${mark}`) }));
  expect(res.status).toBe(303);
  return one<{ id: number }>("SELECT max(id) AS id FROM versions WHERE site_id = ?", site.id).id;
}
const publishVersion = async (site: Site, versionId: number) =>
  expect((await post(`/sites/${site.id}/versions/${versionId}/publish`, p.owner)).status).toBe(303);

type Tag = { name: string; attributes: Record<string, string> };
const decode = (s: string) =>
  s.replace(/&(?:lt|gt|quot|amp|#39|#x27);/gi, (e) => ({ "&lt;": "<", "&gt;": ">", "&quot;": '"', "&amp;": "&", "&#39;": "'", "&#x27;": "'" })[e.toLowerCase()]!);

/** Every opening tag, whatever the order or the case of its attributes. */
function tagsOf(markup: string): Tag[] {
  return [...markup.matchAll(/<([a-z][a-z0-9-]*)((?:\s+[^\s=>"'/]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'>]+))?|\s*\/)*)\s*>/gi)].map((m) => ({
    name: m[1]!.toLowerCase(),
    attributes: Object.fromEntries(
      [...m[2]!.matchAll(/([^\s=>"'/]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g)].map((a) => [
        a[1]!.toLowerCase(),
        decode(a[2] ?? a[3] ?? a[4] ?? ""),
      ]),
    ),
  }));
}

const BLOCK = /<script\b(?=[^>]*\sid="page-data")[^>]*>([\s\S]*?)<\/script/gi;

/** The data block, read as a browser reads it: up to the first "</script". */
function pageData(body: string): { page: string; props: unknown } {
  const blocks = [...body.matchAll(BLOCK)];
  expect(blocks.length, "one block with the id page-data").toBe(1);
  const text = blocks[0]![1]!;
  // "<!--<script" would make the parser skip the block's own end, so no "<" at all.
  expect(text.includes("<"), "no < inside the data block").toBe(false);
  const data = JSON.parse(text) as { page: string; props: unknown };
  expect(typeof data.page).toBe("string");
  return data;
}
/** What a person without script gets: the page without its data block, and the words on it (the choices of a filter are not among them). */
const markupOf = (body: string) => body.replace(BLOCK, "<script").replace(/<!-- -->/g, "");
const wordsOf = (body: string) =>
  decode(markupOf(body).replace(/^[\s\S]*<body[^>]*>/i, "").replace(/<select\b[\s\S]*?<\/select>/gi, "").replace(/<[^>]*>/g, ""));

function stringsIn(value: unknown): string[] {
  if (typeof value === "string") return [value];
  if (value && typeof value === "object") return Object.values(value).flatMap(stringsIn);
  return [];
}

/** Every page of the route table, with real ids in it. */
function pagePaths(site: Site): string[] {
  const patterns = routes.filter((r) => r.method === "GET" && !r.pattern.startsWith("/assets/")).map((r) => r.pattern);
  return [...new Set([...patterns, "/kit"])].map((pattern) => pattern.replace(":id", String(site.id)));
}

/** Nothing the strict policy would block, and nothing the page needs is missing. */
function expectWellBuilt(what: string, body: string) {
  pageData(body);
  const tags = tagsOf(markupOf(body));
  const scripts = tagsOf(body).filter((t) => t.name === "script").map((t) => t.attributes);
  const links = tags.filter((t) => t.name === "link" && /stylesheet/i.test(t.attributes.rel ?? "")).map((t) => t.attributes.href);
  expect([what, tags.filter((t) => t.attributes.id === "root").length]).toEqual([what, 1]);
  expect([what, scripts.length, scripts.filter((s) => s.src === SCRIPT && s.type === "module").length]).toEqual([what, 2, 1]);
  expect([what, scripts.find((s) => s.id === "page-data")?.type]).toEqual([what, "application/json"]);
  expect([what, links]).toEqual([what, [STYLESHEET]]);
  const inline = tags.filter(
    (t) =>
      t.name === "style" ||
      Object.entries(t.attributes).some(([name, value]) => name === "style" || name.startsWith("on") || /^\s*(javascript|data):/i.test(value)),
  );
  expect([what, inline]).toEqual([what, []]);
}

/** Sends bytes as they are: fetch would tidy the path first. */
function raw(path: string): Promise<{ status: number; body: string }> {
  return new Promise((done, fail) => {
    let got = "";
    const socket = connect(p.port, "127.0.0.1", () =>
      socket.write(`GET ${path} HTTP/1.1\r\nHost: portal.${p.baseDomain}\r\nConnection: close\r\n\r\n`),
    );
    const timer = setTimeout(() => socket.destroy(), 5000);
    socket.on("data", (d) => (got += d.toString("latin1")));
    socket.on("error", fail);
    socket.on("close", () => {
      clearTimeout(timer);
      const cut = got.indexOf("\r\n\r\n");
      done({ status: Number(/^HTTP\/1\.1 (\d{3})/.exec(got)?.[1] ?? 0), body: cut < 0 ? "" : got.slice(cut + 4) });
    });
  });
}

// ---- cases ------------------------------------------------------------------

describe("how a page is built", () => {
  test("every page, for every kind of person: one root, one data block, one script, one stylesheet, nothing inline", async () => {
    const site = await createSite(freshName("built"), "Built");
    let looked = 0;
    for (const [who, member] of Object.entries(actors)) {
      for (const path of pagePaths(site)) {
        const res = await get(path, member);
        if (res.status === 303) continue;
        expect([who, path, [200, 403].includes(res.status)]).toEqual([who, path, true]);
        expectWellBuilt(`${who} ${path}`, await res.text());
        looked++;
      }
    }
    expect(looked).toBeGreaterThan(40);
  });

  test("the message pages and the refused forms are built the same way", async () => {
    const site = await createSite(freshName("messages"));
    const answers: [number, Response][] = [
      [404, await get("/no-such-page", null)],
      [404, await get("/sites/999999")],
      [405, await get("/logout")],
      [403, await post("/sites", p.owner, undefined, { origin: "https://festival.example.test" })],
      [403, await get("/settings", both)],
      [400, await post(`/sites/${site.id}/versions`, p.owner, "garbage", { headers: { "content-type": "multipart/form-data; boundary=B" } })],
      [401, await post("/login", null, new URLSearchParams({ email: "a@example.test", password: "x" }), { headers: { "x-forwarded-for": "203.0.113.50" } })],
      [422, await post("/sites", p.owner, form({ title: "", name: "www" }, { name: "a.pdf", body: "x" }))],
      [422, await post(`/sites/${site.id}/versions`, p.owner, form({}, { name: "a.pdf", body: "x" }))],
      [422, await post("/team", p.owner, new URLSearchParams({ email: "no", password: "x" }))],
      [422, await post("/settings", p.owner, new URLSearchParams({ max_upload_mb: "0" }))],
      [200, await post(`/sites/${site.id}/versions/${site.v1}/preview-link`, p.owner)],
    ];
    for (const [status, res] of answers) {
      expect(res.status).toBe(status);
      expectWellBuilt(`${status} ${res.url}`, await res.text());
    }
  });

  test("a page that fails is still a whole page, and says nothing about the server", async () => {
    const site = await createSite(freshName("fails"));
    const nextId = one<{ seq: number }>("SELECT seq FROM sqlite_sequence WHERE name = 'versions'").seq + 1;
    const blocker = join(p.dataDir, "sites", String(site.id), `${nextId}.html`);
    mkdirSync(blocker);
    const log = spyOn(console, "error").mockImplementation(() => {});
    try {
      const res = await post(`/sites/${site.id}/versions`, p.owner, form({}, { name: "a.html", body: html("never") }), {
        cookie: `${p.owner.cookie}; portal_theme=dark`,
      });
      const body = await res.text();
      expect(res.status).toBe(500);
      expectWellBuilt("500", body);
      expect(tagsOf(body).find((t) => t.name === "html")?.attributes["data-theme"]).toBe("dark");
      expect(wordsOf(body)).toContain("Something went wrong. Nothing was changed.");
      expect(body.includes(ROOT) || body.includes(ROOT.replaceAll("\\", "/")) || body.includes(p.dataDir)).toBe(false);
    } finally {
      log.mockRestore();
      rmSync(blocker, { recursive: true, force: true });
    }
  });

  test("the same page asked for twice is the same bytes, so nothing in it depends on when it was made", async () => {
    const site = await createSite(freshName("twice"));
    const paths = ["/login", "/", `/sites/${site.id}`, "/activity", "/kit"];
    const read = () => Promise.all(paths.map(async (path) => (await get(path, path === "/login" ? null : p.owner)).text()));
    const first = await read();
    await Bun.sleep(1100);
    const second = await read();
    for (const [i, path] of paths.entries()) {
      pageData(first[i]!);
      expect([path, second[i] === first[i]]).toEqual([path, true]);
    }
  });

  test("without script no button is dead and every time says UTC", async () => {
    const site = await createSite(freshName("plain"));
    await publishVersion(site, site.v1);
    await addVersion(site, "v2");
    const answers = [
      ["/login", await (await get("/login", null)).text()],
      ...(await Promise.all(["/", "/sites/new", `/sites/${site.id}`, `/sites/${site.id}/delete`, "/team", "/settings", "/activity", "/account"].map(async (path) => [path, await (await get(path)).text()]))),
      ["preview link", await (await post(`/sites/${site.id}/versions/${site.v1}/preview-link`, p.owner)).text()],
    ] as [string, string][];
    for (const [path, body] of answers) {
      pageData(body);
      const markup = markupOf(body);
      // Theme and Copy only work with script, so they may only appear with it.
      const dead = tagsOf(markup).filter((t) => t.name === "button" && t.attributes.type?.toLowerCase() === "button");
      expect([path, dead]).toEqual([path, []]);
      const outside = tagsOf(markup.replace(/<form\b[\s\S]*?<\/form>/gi, "")).filter((t) => t.name === "button" && !t.attributes.form);
      expect([path, outside]).toEqual([path, []]);
      for (const [, text] of markup.matchAll(/<time\b[^>]*>([^<]*)</gi)) expect([path, text]).toEqual([path, expect.stringMatching(/^\d{4}-\d\d-\d\d \d\d:\d\d UTC$/)]);
    }
    const uploads = tagsOf(markupOf(answers.find(([path]) => path === `/sites/${site.id}`)![1])).filter((t) => t.name === "form" && t.attributes.action === `/sites/${site.id}/versions`);
    expect(uploads.map((t) => [t.attributes.method?.toLowerCase(), t.attributes.enctype])).toEqual([["post", "multipart/form-data"]]);
  });
});

describe("the data written into a page", () => {
  const hostile = [
    `</script><img src=x onerror=1>`,
    `<!--<script>`,
    `]]><![CDATA[ </SCRIPT >`,
    `a\u2028b\u2029c`,
    `$& $' $\` $1 $$`,
    `\\u003c/script\\u003e \\" \\`,
    `"'&amp;&lt;b&gt;`,
    `\u0645\u0647\u0631\u062c\u0627\u0646 \u6625\u306e\u796d\u308a \u{1F389}`,
    `{"page":"kit","props":{}}`,
  ];

  test("a hostile title and file name come back exactly, in the data and on the page, and start nothing", async () => {
    for (const text of hostile) {
      const site = await createSite(freshName("hostile"), text, `${text}.html`);
      const stored = one<{ title: string }>("SELECT title FROM sites WHERE id = ?", site.id).title;
      const file = one<{ name: string }>("SELECT file_name AS name FROM versions WHERE id = ?", site.v1).name;
      expect(stored).toBe(text);
      for (const path of ["/", `/sites/${site.id}`, `/sites/${site.id}/delete`, `/?q=${encodeURIComponent(text)}`]) {
        const body = await (await get(path)).text();
        const strings = stringsIn(pageData(body).props);
        expect([path, strings.some((s) => s.includes(stored))]).toEqual([path, true]);
        expect([path, wordsOf(body).includes(stored)]).toEqual([path, true]);
        expectWellBuilt(`${path} ${text}`, body);
        expect([path, tagsOf(markupOf(body)).filter((t) => t.name === "img")]).toEqual([path, []]);
        expect([path, body.match(/<\/title/gi)?.length]).toEqual([path, 1]);
        if (path === `/sites/${site.id}`) {
          expect(strings).toContain(file);
          expect(wordsOf(body)).toContain(file);
          expect(decode(/<title>([\s\S]*?)<\/title>/i.exec(body)![1]!)).toBe(`${stored} · Microsite Portal`);
        }
      }
    }
  });

  test("a hostile email does the same on the team page, in the log and in the sign-in form", async () => {
    const email = `</script><img/src=x/onerror=1>"'@example.test`;
    expect((await post("/team", p.owner, new URLSearchParams({ email, password: "0123456789" }))).status).toBe(303);
    const pages: [string, Response][] = [
      ["/team", await get("/team")],
      ["/activity", await get("/activity")],
      ["/login", await post("/login", null, new URLSearchParams({ email, password: "x" }), { headers: { "x-forwarded-for": "203.0.113.51" } })],
    ];
    for (const [path, res] of pages) {
      const body = await res.text();
      expect([path, stringsIn(pageData(body).props).some((s) => s.includes(email))]).toEqual([path, true]);
      expectWellBuilt(path, body);
      expect([path, tagsOf(markupOf(body)).filter((t) => t.name === "img")]).toEqual([path, []]);
    }
  });

  test("no page carries a secret, a database row or a path of the server", async () => {
    const site = await createSite(freshName("secret"));
    await publishVersion(site, site.v1);
    const token = p.owner.cookie.split("=")[1]!;
    const key = one<{ value: string }>("SELECT value FROM settings WHERE key = 'preview_key'").value;
    const keyBytes = Buffer.from(key, "hex");
    const secrets: Record<string, string> = {
      "a password hash": "$argon2",
      "the name of the hash column": "password_hash",
      "the name of the hash field": "passwordHash",
      "the session": token,
      "the stored session": createHash("sha256").update(token).digest("hex"),
      "the preview key": key,
      "the preview key as base64": keyBytes.toString("base64").replace(/=+$/, ""),
      "the preview key as base64url": keyBytes.toString("base64url"),
      "the hash of a file": one<{ sha256: string }>("SELECT sha256 FROM versions WHERE id = ?", site.v1).sha256,
      "the data folder": p.dataDir,
      "the data folder in JSON": JSON.stringify(p.dataDir).slice(1, -1),
      "the code folder": ROOT,
      "the code folder in JSON": JSON.stringify(ROOT).slice(1, -1),
    };
    const answers: [string, Response][] = [["preview link", await post(`/sites/${site.id}/versions/${site.v1}/preview-link`, p.owner)]];
    for (const path of pagePaths(site)) if (path !== "/login") answers.push([path, await get(path)]);
    for (const [path, res] of answers) {
      expect([path, res.status]).toEqual([path, 200]);
      const body = await res.text();
      pageData(body);
      for (const [what, secret] of Object.entries(secrets)) expect([path, what, body.includes(secret)]).toEqual([path, what, false]);
    }
  });

  test("a password that was typed never comes back, whatever was wrong with the form", async () => {
    const typed = "typed-Secret-4711";
    const forms: [number, Response][] = [
      [401, await post("/login", null, new URLSearchParams({ email: p.owner.email, password: typed }), { headers: { "x-forwarded-for": "203.0.113.52" } })],
      [422, await post("/team", p.owner, new URLSearchParams({ email: "no-at-sign", password: typed }))],
      [422, await post("/account/password", none, new URLSearchParams({ current_password: typed, new_password: `${typed}-new` }), { headers: { "x-forwarded-for": "203.0.113.53" } })],
    ];
    for (const [status, res] of forms) {
      const body = await res.text();
      expect(res.status).toBe(status);
      pageData(body);
      expect([res.url, body.includes(typed)]).toEqual([res.url, false]);
    }
  });

  test("the board carries every row when it was opened with a filter, so clearing the box brings them back", async () => {
    const wanted = await createSite(freshName("needle"));
    const other = await createSite(freshName("haystack"));
    const body = await (await get(`/?q=${wanted.name}`)).text();
    const strings = stringsIn(pageData(body).props);
    expect([strings.some((s) => s.includes(wanted.name)), strings.some((s) => s.includes(other.name))]).toEqual([true, true]);
    expect([markupOf(body).includes(wanted.name), markupOf(body).includes(other.name)]).toEqual([true, false]);
  });

  test("the new site page knows which names are taken, so what it says is free is free", async () => {
    const site = await createSite("www-2");
    const body = await (await get("/sites/new", prepare)).text();
    expect(stringsIn(pageData(body).props)).toContain(site.name);
    // The server gives a free name when the field is empty. A suggestion sent as if typed would be refused instead.
    const field = tagsOf(markupOf(body)).find((t) => t.name === "input" && t.attributes.name === "name");
    expect(field?.attributes.value ?? "").toBe("");
  });
});

describe("the files of the pages", () => {
  test("the four names answer without a session, with their type, the same bytes each time, and 304 when known", async () => {
    for (const [path, type] of ASSETS) {
      const first = await get(path, null);
      expect([path, first.status]).toEqual([path, 200]);
      const bytes = await first.bytes();
      const etag = first.headers.get("etag") ?? "";
      expect([path, first.headers.get("content-type")]).toEqual([path, expect.stringMatching(type)]);
      expect([path, first.headers.get("x-content-type-options")]).toEqual([path, "nosniff"]);
      expect([path, first.headers.get("cross-origin-resource-policy")]).toEqual([path, "same-origin"]);
      expect([path, first.headers.get("set-cookie")]).toEqual([path, null]);
      expect([path, first.headers.get("cache-control")]).toEqual([path, expect.not.stringContaining("no-store")]);
      expect([path, etag]).toEqual([path, expect.stringMatching(/^(W\/)?"[^"]+"$/)]);
      expect([path, bytes.length > 1000]).toEqual([path, true]);

      const again = await get(path);
      expect([path, again.headers.get("etag"), Buffer.compare(await again.bytes(), bytes)]).toEqual([path, etag, 0]);
      for (const known of [etag, `"other", ${etag}`]) {
        const same = await get(path, null, { headers: { "if-none-match": known } });
        expect([path, known, same.status, (await same.bytes()).length]).toEqual([path, known, 304, 0]);
      }
      expect([path, (await get(path, null, { headers: { "if-none-match": '"other"' } })).status]).toEqual([path, 200]);
      const head = await get(path, null, { method: "HEAD" });
      expect([path, head.status, (await head.bytes()).length]).toEqual([path, 200, 0]);
    }
    const tags = await Promise.all(ASSETS.map(async ([path]) => (await get(path, null)).headers.get("etag")));
    expect(new Set(tags).size).toBe(ASSETS.length);
    for (const font of FONTS) expect(Buffer.from((await (await get(font, null)).bytes()).slice(0, 4)).toString("latin1")).toBe("wOF2");
  });

  test("the stylesheet asks only for the portal's own files", async () => {
    const res = await get(STYLESHEET, null);
    const css = await res.text();
    const asked = [...css.matchAll(/url\(\s*["']?([^"')]+)["']?\s*\)/gi)].map((m) => new URL(m[1]!, `${p.adminOrigin}${STYLESHEET}`));
    expect(asked.map((u) => u.pathname).sort()).toEqual([...FONTS].sort());
    expect(asked.every((u) => u.origin === p.adminOrigin)).toBe(true);
    expect(/@import|data:/i.test(css)).toBe(false);
  });

  test("the script carries the shared rules and nothing of the server", async () => {
    const res = await get(SCRIPT, null);
    expect(res.status).toBe(200);
    const js = await res.text();
    // The sentences of the rules, which can only be there because the rule files are.
    for (const sentence of ["Use only lowercase letters, digits and hyphens.", "is reserved.", "is not an .html file."]) {
      expect([sentence, js.includes(sentence)]).toEqual([sentence, true]);
    }
    for (const server of ["password_hash", "passwordHash", "preview_key", "INSERT INTO", "bun:sqlite", "node:crypto", "argon2", "portal.db", ROOT, JSON.stringify(ROOT).slice(1, -1), ROOT.replaceAll("\\", "/")]) {
      expect([server, js.includes(server)]).toEqual([server, false]);
    }
  });

  test("no other name under /assets answers with a file", async () => {
    for (const [path] of ASSETS) expect([path, (await get(path, null)).status]).toEqual([path, 200]);
    const paths = [
      "/assets", "/assets/", "/assets/app.js/", "/assets/APP.JS", "/assets/app.js.map", "/assets/app.js%00", "/assets/app.js%20", "/assets/%61pp.js",
      "/assets/client.tsx", "/assets/kit.css", "/assets/package.json", "/assets//app.js", "/assets/../portal.db", "/assets/%2e%2e/portal.db",
      "/assets/..%2f..%2fpackage.json", "/assets/..%5c..%5cpackage.json", "/assets/..\\..\\package.json", "/assets/%00", "/assets/%zz",
      "/assets/__proto__", "/assets/constructor", "/assets/toString", "/assets/C:%5cWindows%5cwin.ini", `/assets/${"a".repeat(5000)}`,
    ];
    for (const path of paths) {
      const got = await raw(path);
      expect([path.slice(0, 60), got.status]).toEqual([path.slice(0, 60), 404]);
      expect([path.slice(0, 60), got.body.includes("This page does not exist.")]).toEqual([path.slice(0, 60), true]);
    }
    expect((await post(SCRIPT, p.owner)).status).toBe(405);
  });

  test("a site's address never answers with them", async () => {
    const site = await createSite(freshName("site-assets"));
    await publishVersion(site, site.v1);
    for (const [path] of ASSETS) {
      expect([path, (await get(path, null)).status]).toEqual([path, 200]);
      for (const name of [site.name, "no-such-site"]) {
        const res = await p.site(name, path);
        expect([name, path, res.status, (await res.text()).includes("There is no site at this address.")]).toEqual([name, path, 404, true]);
      }
    }
  });
});

describe("the theme cookie", () => {
  const themeOf = (body: string) => tagsOf(body).find((t) => t.name === "html")!.attributes["data-theme"];
  const withTheme = (value: string, who: Member | null) => ({ cookie: `${who ? `${who.cookie}; ` : ""}portal_theme=${value}` });

  test("light and dark are written on every page, also on the ones that refuse", async () => {
    for (const theme of ["light", "dark"]) {
      const pages: [string, Member | null][] = [["/login", null], ["/no-such-page", null], ["/", p.owner], ["/team", none], ["/logout", p.owner], ["/sites/999999", p.owner]];
      for (const [path, who] of pages) {
        const res = await p.admin(path, withTheme(theme, who));
        expect([path, themeOf(await res.text())]).toEqual([path, theme]);
        expect([path, res.headers.get("set-cookie")]).toEqual([path, null]);
      }
      expect(themeOf(await (await p.admin("/", { cookie: `portal_theme=${theme}; ${p.owner.cookie}` })).text())).toBe(theme);
    }
    expect(themeOf(await (await get("/login", null)).text())).toBeUndefined();
  });

  test("any other value is no cookie at all, and appears nowhere", async () => {
    expect(themeOf(await (await p.admin("/login", withTheme("dark", null))).text())).toBe("dark");
    const plain = { login: await (await get("/login", null)).text(), board: await (await get("/")).text() };
    const values = [
      "", "Dark", "DARK", "darkk", "dark,light", '"dark"', "dark%22", "%64ark", "system", "null", "constructor", "__proto__",
      `dark" onload="alert(1)`, `dark"><script>alert(1)</script>`, `'><img src=x onerror=1>`, "$&", "z".repeat(8000),
    ];
    for (const value of values) {
      const login = await p.admin("/login", withTheme(value, null));
      expect([value.slice(0, 40), login.status, (await login.text()) === plain.login]).toEqual([value.slice(0, 40), 200, true]);
      const board = await p.admin("/", withTheme(value, p.owner));
      expect([value.slice(0, 40), board.status, (await board.text()) === plain.board]).toEqual([value.slice(0, 40), 200, true]);
    }
  });

  test("a site gets nothing from it", async () => {
    expect(themeOf(await (await p.admin("/login", withTheme("dark", null))).text())).toBe("dark");
    const site = await createSite(freshName("theme-site"));
    await publishVersion(site, site.v1);
    const res = await p.site(site.name, "/", { cookie: "portal_theme=dark" });
    expect(await res.text()).toBe(html(site.name));
  });
});

describe("the page of parts", () => {
  test("is for people of the team", async () => {
    const signedOut = await get("/kit", null);
    expect([signedOut.status, signedOut.headers.get("location")]).toEqual([303, "/login"]);
    for (const [who, member] of Object.entries(actors)) {
      if (member) expect([who, (await get("/kit", member)).status]).toEqual([who, 200]);
    }
    expect((await post("/kit", p.owner)).status).toBe(405);
  });

  test("shows made-up data only, and pressing a button on it changes nothing", async () => {
    const site = await createSite(freshName("kit-real"), "A real title 8c1f");
    const res = await get("/kit");
    const body = await res.text();
    expect(res.status).toBe(200);
    expect([body.includes(site.name), body.includes(site.title), body.includes(both.email)]).toEqual([false, false, false]);
    const forms = tagsOf(markupOf(body)).filter((t) => t.name === "form" && t.attributes.method?.toLowerCase() === "post");
    expect(forms.map((t) => t.attributes.action).filter((action) => action !== "/logout" && action !== "/kit")).toEqual([]);
    expect(tagsOf(markupOf(body)).filter((t) => "formaction" in t.attributes)).toEqual([]);
  });
});

describe("what the board and a site page say", () => {
  const board = async (query = "") => wordsOf(await (await get(`/${query}`)).text()).replace(/\s+/g, " ");
  const sitePage = async (site: Site) => wordsOf(await (await get(`/sites/${site.id}`)).text()).replace(/\s+/g, " ");

  test("a draft newer than the live version waits, a version that was live before does not", async () => {
    const site = await createSite(freshName("waits"));
    const only = `?q=${site.name}`;
    expect(await board(only)).toContain("v1 waits to be published");
    expect(await board(only)).toContain("Not published yet");
    await publishVersion(site, site.v1);
    expect(await board(only)).toContain("Live, version 1");
    expect(await board(only)).not.toContain("waits to be published");
    const v2 = await addVersion(site, "v2");
    expect(await board(only)).toContain("v2 waits to be published");
    await publishVersion(site, v2);
    expect(await board(only)).toContain("Live, version 2");
    // Going back to v1 was a decision: v2 is an earlier version now, not one that waits.
    await publishVersion(site, site.v1);
    expect(await board(only)).toContain("Live, version 1");
    expect(await board(only)).not.toContain("waits to be published");
    await addVersion(site, "v3");
    expect((await post(`/sites/${site.id}/offline`, p.owner)).status).toBe(303);
    expect(await board(only)).toContain("Offline");
    expect(await board(only)).toContain("v3 waits to be published");
    expect(await sitePage(site)).not.toContain("Live, version");
  });

  test("the counts are of all sites, whatever the filter, and right for one", async () => {
    const own = await startPortal();
    try {
      const read = async (query = "") => wordsOf(await (await own.admin(`/${query}`, { cookie: own.owner.cookie })).text()).replace(/\s+/g, " ");
      expect(await read()).toContain("No sites yet.");
      expect(await read()).toContain("your-first-site.example.test");
      const send = (name: string) => own.admin("/sites", { cookie: own.owner.cookie, body: form({ title: name, name }, { name: "a.html", body: html(name) }) });
      expect((await send("alpha")).status).toBe(303);
      expect(await read()).toContain("1 site, 0 live");
      expect((await send("beta")).status).toBe(303);
      expect((await own.admin("/sites/1/versions/1/publish", { method: "POST", cookie: own.owner.cookie })).status).toBe(303);
      expect(await read()).toContain("2 sites, 1 live");
      expect(await read("?q=beta")).toContain("2 sites, 1 live");
      expect(await read()).not.toContain("your-first-site");
    } finally {
      await own.stop();
    }
  });

  test("the last change names who made it, a version row says its state, size, time and person", async () => {
    const site = await createSite(freshName("who"));
    expect((await post(`/sites/${site.id}/versions/${site.v1}/publish`, publish)).status).toBe(303);
    const when = String.raw`\d{4}-\d\d-\d\d \d\d:\d\d UTC`;
    expect(await board(`?q=${site.name}`)).toMatch(new RegExp(`Changed ${when} by ${publish.email}`));
    const v2 = await addVersion(site, "v2");
    expect(await sitePage(site)).toMatch(new RegExp(`Draft, \\d+ bytes, uploaded ${when} by ${p.owner.email}`));
    expect(await sitePage(site)).toMatch(new RegExp(`Live, \\d+ bytes, uploaded ${when} by ${p.owner.email}`));
    const preview = wordsOf(await (await post(`/sites/${site.id}/versions/${v2}/preview-link`, publish)).text()).replace(/\s+/g, " ");
    expect(preview).toMatch(new RegExp(`Preview link for v2, works until ${when}`));
  });
});

describe("the code of the pages", () => {
  const sources = () =>
    (readdirSync(join(ROOT, "src"), { recursive: true, encoding: "utf8" }) as string[])
      .filter((f) => /\.tsx?$/.test(f))
      .map((f) => ({ file: f.replaceAll("\\", "/"), text: readFileSync(join(ROOT, "src", f), "utf8") }));

  test("no style prop, no raw markup, and every sentence of a rule is written once", () => {
    const pages = sources().filter((s) => s.file.startsWith("ui/"));
    expect(pages.some((s) => s.file.endsWith(".tsx"))).toBe(true);
    for (const { file, text } of pages) {
      expect([file, /\sstyle=\{/.test(text)]).toEqual([file, false]);
      expect([file, text.includes("dangerouslySetInnerHTML")]).toEqual([file, false]);
    }
    const everything = sources().map((s) => s.text).join("\n");
    for (const sentence of [
      "Use only lowercase letters, digits and hyphens.",
      "The name cannot start or end with a hyphen.",
      "is reserved.",
      "is already used by another site.",
      "Enter a title of 1 to",
      "is not an .html file.",
      "This file is empty.",
      "This file is larger than the limit of",
      "Choose an HTML file to upload.",
      "There is no site at this address.",
    ]) {
      expect([sentence, everything.split(sentence).length - 1]).toEqual([sentence, 1]);
    }
  });
});
