import { afterAll, beforeAll, expect, setDefaultTimeout, spyOn, test } from "bun:test";
import * as fs from "node:fs";
import { join } from "node:path";
import { startPortal, type Portal } from "./harness";
import { act, addVersion, createSite, db, expectFilesToMatchRows, form, getPage, html, liveSite, one, all, publish } from "./helpers";

setDefaultTimeout(60_000);
let p: Portal;
beforeAll(async () => {
  p = await startPortal();
});
afterAll(() => p?.stop());

const create = (fields: Record<string, string>, file: { name: string; body: string } | undefined = { name: "a.html", body: html("x") }) =>
  p.admin("/sites", { cookie: p.owner.cookie, body: form(fields, file) });
const logOf = (id: number) => all<{ action: string }>(p, "SELECT action FROM activity WHERE site_id = ? ORDER BY id", id).map((r) => r.action);

test("the empty list offers a new site", async () => {
  const page = await getPage(p, "/");
  expect(page).toContain("No sites yet.");
  expect(page).toContain('href="/sites/new"');
});

test("a new site is online, unpublished, with a draft v1", async () => {
  const site = await createSite(p, "first");
  expect(one(p, "SELECT status, published_version_id AS live FROM sites WHERE id = ?", site.id)).toEqual({ status: "online", live: null });
  expect(one(p, "SELECT number, published_at, uploaded_by_email AS who FROM versions WHERE site_id = ?", site.id)).toEqual({
    number: 1,
    published_at: null,
    who: p.owner.email,
  });
  expect((await p.site("first", "/")).status).toBe(404);
  expect(logOf(site.id)).toEqual(["site-created"]);
  const page = await getPage(p, `/sites/${site.id}`);
  for (const want of ['<span class="plate-name">first</span><span class="plate-domain">.example.test</span>', "Not published", "Draft, ", ">Publish<", "UTC"]) expect(page).toContain(want);
});

test("an empty name uses the suggestion from the title", async () => {
  expect((await create({ title: "  Campus Festival ", name: "" })).status).toBe(303);
  expect((await create({ title: "Campus Festival" })).status).toBe(303);
  expect(all(p, "SELECT name, title FROM sites WHERE title = 'Campus Festival' ORDER BY id")).toEqual([
    { name: "campus-festival", title: "Campus Festival" },
    { name: "campus-festival-2", title: "Campus Festival" },
  ]);
});

test("a title holds 1 to 100 characters", async () => {
  for (const title of ["", "   ", "a".repeat(101)]) {
    const res = await create({ title, name: "" });
    expect([title.length, res.status]).toEqual([title.length, 422]);
    expect(await res.text()).toContain("Enter a title of 1 to 100 characters.");
  }
  expect((await create({ title: "é".repeat(100), name: "long-title" })).status).toBe(303);
});

test("a refused form keeps the typed values and asks for the file again", async () => {
  const res = await create({ title: "Kept title", name: "Kept Name" });
  expect(res.status).toBe(422);
  const page = await res.text();
  for (const want of ['value="Kept title"', 'value="Kept Name"', "Use only lowercase letters, digits and hyphens."]) {
    expect(page).toContain(want);
  }
  const bad = await create({ title: "Kept title", name: "fine" }, { name: "a.txt", body: "x" });
  const second = await bad.text();
  expect(second).toContain("is not an .html file.");
  expect(second).toContain("Choose the file again.");
  expect(second).toContain('value="fine"');
});

test("the list filters and orders", async () => {
  const zebra = await liveSite(p, "zebra");
  const apple = await createSite(p, "apple");
  await act(p, `/sites/${apple.id}/offline`);
  const names = async (query: string) => [...(await getPage(p, `/${query}`)).matchAll(/<span class="plate-name">(zebra|apple)</g)].map((m) => m[1]!);
  expect(await names("?sort=name")).toEqual(["apple", "zebra"]);
  expect(await names("?q=ZEB")).toEqual(["zebra"]);
  expect(await names("?state=offline")).toEqual(["apple"]);
  expect(await names("?state=live")).toEqual(["zebra"]);
  expect((await names("?state=nonsense&sort=nonsense")).sort()).toEqual(["apple", "zebra"]);
  // The newest activity decides.
  await Bun.sleep(1100);
  await act(p, `/sites/${zebra.id}/offline`);
  expect(await names("")).toEqual(["zebra", "apple"]);
  expect(await getPage(p, "/?q=no-such")).toContain("Nothing matches this filter.");
});

test("offline and online: a second press changes nothing and logs nothing", async () => {
  const site = await liveSite(p);
  for (const action of ["online", "offline", "offline", "online", "online"]) {
    expect((await act(p, `/sites/${site.id}/${action}`)).status).toBe(303);
  }
  expect(logOf(site.id)).toEqual(["site-created", "published", "site-taken-offline", "site-put-online"]);
  expect((await p.site(site.name, "/")).status).toBe(200);
});

test("delete asks first, then removes rows and files and keeps the log", async () => {
  const site = await liveSite(p);
  expect(await getPage(p, `/sites/${site.id}/delete`)).toContain("Delete site");
  const res = await act(p, `/sites/${site.id}/delete`);
  expect([res.status, res.headers.get("location")]).toEqual([303, "/"]);
  expect(all(p, "SELECT id FROM versions WHERE site_id = ?", site.id)).toEqual([]);
  expect(fs.existsSync(join(p.dataDir, "sites", String(site.id)))).toBe(false);
  expect(logOf(site.id)).toEqual(["site-created", "published", "site-deleted"]);
  expect(await getPage(p, "/activity")).toContain(site.name);
  expectFilesToMatchRows(p);
});

test("when the folder cannot be removed the site is still gone and one line is logged", async () => {
  const site = await liveSite(p);
  const rm = spyOn(fs, "rmSync").mockImplementation(() => {
    throw new Error("held open");
  });
  const log = spyOn(console, "error").mockImplementation(() => {});
  try {
    expect((await act(p, `/sites/${site.id}/delete`)).status).toBe(303);
    expect(log).toHaveBeenCalledTimes(1);
    expect(String(log.mock.calls[0]![0])).toContain("held open");
  } finally {
    rm.mockRestore();
    log.mockRestore();
  }
  expect(all(p, "SELECT id FROM sites WHERE id = ?", site.id)).toEqual([]);
  expect((await p.site(site.name, "/")).status).toBe(404);
  fs.rmSync(join(p.dataDir, "sites", String(site.id)), { recursive: true });
});

test("a form that had a file asks for it again when only the title or the name was wrong", async () => {
  for (const fields of [{ title: "", name: "ask-again" }, { title: "Fine", name: "Not Fine" }]) {
    const res = await create(fields);
    expect(res.status).toBe(422);
    expect(await res.text()).toContain("Choose the file again.");
  }
});

test("each version is labelled Live, Draft or Earlier", async () => {
  const site = await liveSite(p);
  await publish(p, site, await addVersion(p, site, "v2"));
  await addVersion(p, site, "v3");
  const page = await getPage(p, `/sites/${site.id}`);
  // An earlier version is named by no word: its line starts with the size.
  const states = [...page.matchAll(/<li class="version"[^>]*><div class="version-n">v(\d)<\/div>.*?<div class="version-meta">(Live|Draft|\d+)/gs)].map(
    (m) => `${m[1]} ${/^\d/.test(m[2]!) ? "Earlier" : m[2]}`,
  );
  expect(states).toEqual(["3 Draft", "2 Live", "1 Earlier"]);
});

test("one bad row does not break the pages that list it", async () => {
  const own = await startPortal();
  try {
    const bad = await liveSite(own, "bad-row");
    const good = await liveSite(own, "good-row");
    db(own, (d) => {
      d.run("PRAGMA foreign_keys = OFF");
      d.query("UPDATE sites SET published_version_id = 999999 WHERE id = ?").run(bad.id);
      d.query("UPDATE activity SET at = 'yesterday' WHERE site_id = ?").run(bad.id);
    });
    for (const path of ["/", `/sites/${bad.id}`, "/activity"]) {
      const page = await getPage(own, path);
      expect([path, page.includes("unknown"), page.includes("vnull")]).toEqual([path, true, false]);
      if (path !== `/sites/${bad.id}`) expect(page).toContain("good-row");
      if (path !== "/activity") expect(page).toContain("Not published");
    }
    expect(await getPage(own, "/?state=unpublished")).toContain('<span class="plate-name">bad-row</span>');
    expect((await own.site("bad-row", "/")).status).toBe(404);
    expect((await own.site(good.name, "/")).status).toBe(200);
  } finally {
    await own.stop();
  }
});

test("a partial file that cannot be removed gets one line in the server log", async () => {
  const site = await liveSite(p);
  const log = spyOn(console, "error").mockImplementation(() => {});
  const unlink = spyOn(fs, "unlinkSync").mockImplementation(() => {
    throw Object.assign(new Error("held open"), { code: "EPERM" });
  });
  db(p, (d) => d.run("CREATE TRIGGER broken BEFORE INSERT ON activity BEGIN SELECT RAISE(ABORT, 'on purpose'); END"));
  try {
    const res = await p.admin(`/sites/${site.id}/versions`, { cookie: p.owner.cookie, body: form({}, { name: "a.html", body: html("x") }) });
    expect(res.status).toBe(500);
    const lines = log.mock.calls.map((c) => String(c[0])).filter((l) => l.includes("held open"));
    expect(lines).toHaveLength(1);
  } finally {
    db(p, (d) => d.run("DROP TRIGGER broken"));
    unlink.mockRestore();
    log.mockRestore();
  }
});
