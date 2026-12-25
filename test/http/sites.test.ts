import { afterAll, beforeAll, expect, setDefaultTimeout, spyOn, test } from "bun:test";
import * as fs from "node:fs";
import { join } from "node:path";
import { startPortal, type Portal } from "./harness";
import { act, createSite, expectFilesToMatchRows, form, getPage, html, liveSite, one, all } from "./helpers";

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
  for (const want of ["https://first.example.test/", "Not published", "draft", ">Publish<", "UTC"]) expect(page).toContain(want);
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
  const names = async (query: string) => [...(await getPage(p, `/${query}`)).matchAll(/>(zebra|apple)\.example\.test</g)].map((m) => m[1]!);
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
