// Every route in the table, tried by every kind of person.
import { afterAll, beforeAll, describe, expect, setDefaultTimeout, spyOn, test } from "bun:test";
import { routes, type Route } from "../../src/admin/routes";
import type { Action } from "../../src/rules/permissions";
import { startPortal, type Member, type Portal, type Req } from "./harness";
import { act, addVersion, createSite, db, form, freshName, getPage, html, liveSite, one, publish, raw, snapshot } from "./helpers";

setDefaultTimeout(60_000);

const ACTORS = ["anonymous", "none", "prepare", "publish", "both", "owner"] as const;
type ActorName = (typeof ACTORS)[number];
// The permission table of docs/architecture.md, written out again on purpose: the test must not ask the code it tests.
const ALLOWED: Record<string, ActorName[]> = {
  "site.view": ["none", "prepare", "publish", "both", "owner"],
  "activity.view": ["none", "prepare", "publish", "both", "owner"],
  "account.password": ["none", "prepare", "publish", "both", "owner"],
  "site.create": ["prepare", "both", "owner"],
  "version.upload": ["prepare", "both", "owner"],
  "preview.create": ["prepare", "publish", "both", "owner"],
  "version.publish": ["publish", "both", "owner"],
  "site.offline": ["owner"],
  "site.delete": ["owner"],
  "team.manage": ["owner"],
  "settings.manage": ["owner"],
};
const REFUSAL: Record<string, string> = {
  "site.create": "You need the prepare permission to do this. Ask the portal owner.",
  "version.upload": "You need the prepare permission to do this. Ask the portal owner.",
  "version.publish": "You need the publish permission to do this. Ask the portal owner.",
  "preview.create": "You need the prepare or the publish permission to do this. Ask the portal owner.",
  "site.offline": "Only the portal owner can do this.",
  "site.delete": "Only the portal owner can do this.",
  "team.manage": "Only the portal owner can do this.",
  "settings.manage": "Only the portal owner can do this.",
};

// Each route with its action from docs/architecture.md, written out on purpose: the matrix below must not take an action from the code it tests.
const TABLE: Record<string, Action | "public"> = {
  "GET /assets/app.js": "public",
  "GET /assets/app.css": "public",
  "GET /assets/archivo-latin.woff2": "public",
  "GET /assets/archivo-latin-ext.woff2": "public",
  "GET /login": "public",
  "POST /login": "public",
  "POST /logout": "public",
  "GET /": "site.view",
  "GET /sites/new": "site.create",
  "POST /sites": "site.create",
  "GET /sites/:id": "site.view",
  "POST /sites/:id/versions": "version.upload",
  "POST /sites/:id/versions/:vid/preview-link": "preview.create",
  "POST /sites/:id/versions/:vid/publish": "version.publish",
  "POST /sites/:id/offline": "site.offline",
  "POST /sites/:id/online": "site.offline",
  "GET /sites/:id/delete": "site.delete",
  "POST /sites/:id/delete": "site.delete",
  "GET /team": "team.manage",
  "POST /team": "team.manage",
  "POST /team/:uid": "team.manage",
  "POST /team/:uid/remove": "team.manage",
  "GET /settings": "settings.manage",
  "POST /settings": "settings.manage",
  "GET /activity": "activity.view",
  "GET /kit": "activity.view",
  "GET /account": "account.password",
  "POST /account/password": "account.password",
};

test("each route has the action in the permission table", () => {
  expect(Object.fromEntries(routes.map((r) => [`${r.method} ${r.pattern}`, r.action]))).toEqual(TABLE);
  expect(routes).toHaveLength(Object.keys(TABLE).length);
});

let p: Portal;
const actors = {} as Record<ActorName, Member | null>;

beforeAll(async () => {
  p = await startPortal();
  actors.anonymous = null;
  actors.none = await p.addMember({ canPrepare: false, canPublish: false });
  actors.prepare = await p.addMember({ canPrepare: true, canPublish: false });
  actors.publish = await p.addMember({ canPrepare: false, canPublish: true });
  actors.both = await p.addMember({ canPrepare: true, canPublish: true });
  actors.owner = p.owner;
});
afterAll(() => p?.stop());

/** What each POST route is sent, and what it answers when it is allowed. A new route needs a line here. */
const posts: Record<string, (who: Member | null) => { body?: Req["body"]; status: number }> = {
  "/login": () => ({ body: new URLSearchParams({ email: "nobody@example.test", password: "wrong password" }), status: 401 }),
  "/logout": () => ({ status: 303 }),
  "/sites": () => ({ body: form({ title: "T", name: freshName("made") }, { name: "a.html", body: html("x") }), status: 303 }),
  "/sites/:id/versions": () => ({ body: form({}, { name: "a.html", body: html("x") }), status: 303 }),
  "/sites/:id/versions/:vid/preview-link": () => ({ status: 200 }),
  "/sites/:id/versions/:vid/publish": () => ({ status: 303 }),
  "/sites/:id/offline": () => ({ status: 303 }),
  "/sites/:id/online": () => ({ status: 303 }),
  "/sites/:id/delete": () => ({ status: 303 }),
  "/team": () => ({ body: new URLSearchParams({ email: `${freshName("new")}@example.test`, password: "0123456789" }), status: 303 }),
  "/team/:uid": () => ({ body: new URLSearchParams({ can_prepare: "1" }), status: 303 }),
  "/team/:uid/remove": () => ({ status: 303 }),
  "/settings": () => ({ body: new URLSearchParams({ max_upload_mb: "6" }), status: 303 }),
  "/account/password": (who) => ({
    body: new URLSearchParams({ current_password: who?.password ?? "x", new_password: who?.password ?? "0123456789" }),
    status: 303,
  }),
};

async function pathFor(route: Route): Promise<string> {
  let path = route.pattern;
  if (path.includes(":id")) {
    const site = await createSite(p);
    path = path.replace(":id", String(site.id)).replace(":vid", String(site.v1));
  }
  if (path.includes(":uid")) path = path.replace(":uid", String((await p.addMember({ canPrepare: false, canPublish: false })).id));
  return path;
}

describe.each(routes.map((r) => [r.method, r.pattern, r] as const))("%s %s", (method, pattern, route) => {
  test.each([...ACTORS])("%s", async (name) => {
    let who = actors[name];
    // Signing out ends the session, so it gets one of its own.
    if (pattern === "/logout" && who) who = { ...who, cookie: await p.signIn(who.email, who.password) };
    const path = await pathFor(route);
    const sent = method === "POST" ? posts[pattern]!(who) : { status: pattern === "/login" && who ? 303 : 200 };
    const before = snapshot(p);
    const res = await p.admin(path, {
      method,
      ...(who ? { cookie: who.cookie } : {}),
      ...("body" in sent ? { body: sent.body } : {}),
    });

    const action = TABLE[`${method} ${pattern}`]!;
    if (action === "public") return expect(res.status).toBe(sent.status);
    if (!who) {
      expect([res.status, res.headers.get("location")]).toEqual([303, "/login"]);
    } else if (!ALLOWED[action]!.includes(name)) {
      expect(res.status).toBe(403);
      expect(await res.text()).toContain(REFUSAL[action]!);
    } else {
      return expect(res.status).toBe(sent.status);
    }
    expect(snapshot(p)).toEqual(before);
  });
});

test("unknown paths are 404, wrong methods 405", async () => {
  for (const path of ["/nope", "/sites/", "/sites/1/versions/1", "/team/1/remove/x", "/Team"]) {
    const res = await p.admin(path, { cookie: p.owner.cookie });
    expect([path, res.status]).toEqual([path, 404]);
    expect(await res.text()).toContain("This page does not exist.");
  }
  // fetch drops a doubled leading slash before sending, so this one goes as raw bytes.
  const doubled = await raw(p.port, "GET //sites HTTP/1.1\r\nHost: portal.example.test\r\nConnection: close\r\n\r\n");
  expect(doubled.status).toBe(404);
  for (const [method, path] of [["PUT", "/"], ["DELETE", "/sites/1"], ["POST", "/activity"], ["GET", "/sites/1/offline"], ["HEAD", "/logout"]] as const) {
    const res = await p.admin(path, { method, cookie: p.owner.cookie });
    expect([method, path, res.status]).toEqual([method, path, 405]);
  }
});

test("the 405 page says what the address is for", async () => {
  const res = await p.admin("/sites/1/offline", { cookie: p.owner.cookie });
  const page = await res.text();
  expect(page).toContain("This address only receives a form from the portal.");
  expect(page).not.toContain("This page does not exist.");
  expect(page).toContain("Back to the portal");
});

test.each([["POST", "/activity"], ["DELETE", "/"]])("%s %s: the 405 page does not claim a form belongs there", async (method, path) => {
  const res = await p.admin(path, { method, cookie: p.owner.cookie });
  expect(res.status).toBe(405);
  const page = await res.text();
  expect(page).toContain("This address does not take this kind of request.");
  expect(page).not.toContain("only receives a form");
});

test("a handler that throws gives the 500 page and changes nothing", async () => {
  const site = await createSite(p);
  const log = spyOn(console, "error").mockImplementation(() => {});
  db(p, (d) => d.run("CREATE TRIGGER broken BEFORE INSERT ON activity BEGIN SELECT RAISE(ABORT, 'broken on purpose'); END"));
  try {
    const before = snapshot(p);
    const res = await act(p, `/sites/${site.id}/versions/${site.v1}/publish`);
    expect(res.status).toBe(500);
    const page = await res.text();
    expect(page).toContain("Something went wrong. Nothing was changed.");
    expect(page).not.toContain("broken on purpose");
    expect(res.headers.get("content-security-policy")).toContain("default-src 'self'");
    expect(snapshot(p)).toEqual(before);
    expect(log).toHaveBeenCalled();
  } finally {
    db(p, (d) => d.run("DROP TRIGGER broken"));
    log.mockRestore();
  }
});

test("only the buttons a person may use are shown", async () => {
  // v1 has been live, v2 is live, v3 is a draft: both a Restore and a Publish button have a row.
  const site = await liveSite(p);
  await publish(p, site, await addVersion(p, site, "v2"));
  await addVersion(p, site, "v3");
  const buttons = ["Preview link", ">Publish<", ">Restore<", "Take offline", ">Delete<", 'encType="multipart/form-data"', 'href="/team"', 'href="/settings"'];
  const shown = async (name: ActorName) => {
    const page = await getPage(p, `/sites/${site.id}`, actors[name]!);
    const list = await getPage(p, "/", actors[name]!);
    return [...(list.includes('href="/sites/new"') ? ["New site"] : []), ...buttons.filter((s) => page.includes(s))];
  };
  const anonymous = await p.admin("/");
  expect([anonymous.status, await anonymous.text()]).toEqual([303, ""]);
  expect(await shown("none")).toEqual([]);
  expect(await shown("prepare")).toEqual(["New site", "Preview link", 'encType="multipart/form-data"']);
  expect(await shown("publish")).toEqual(["Preview link", ">Publish<", ">Restore<"]);
  expect(await shown("both")).toEqual(["New site", "Preview link", ">Publish<", ">Restore<", 'encType="multipart/form-data"']);
  expect(await shown("owner")).toEqual(["New site", ...buttons]);
  expect(one<{ n: number }>(p, "SELECT count(*) AS n FROM users WHERE role = 'owner'").n).toBe(1);
});
