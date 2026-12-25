import { afterAll, beforeAll, expect, setDefaultTimeout, test } from "bun:test";
import { routes } from "../../src/admin/routes";
import { startPortal, type Portal } from "../http/harness";
import { act, createSite, form, html, snapshot, type Made } from "../http/helpers";
import { badIds } from "./corpus";

setDefaultTimeout(60_000);
let p: Portal;
let site: Made;
let other: Made;
let gone: Made;
beforeAll(async () => {
  p = await startPortal();
  site = await createSite(p);
  other = await createSite(p);
  gone = await createSite(p);
  await act(p, `/sites/${gone.id}/delete`);
});
afterAll(() => p?.stop());

async function expectNotFound(filled: (pattern: string) => string) {
  const before = snapshot(p);
  for (const route of routes.filter((r) => r.pattern.includes(":"))) {
    const path = filled(route.pattern);
    if (path === route.pattern) continue;
    const res = await p.admin(path, {
      method: route.method,
      cookie: p.owner.cookie,
      ...(route.method === "POST" ? { body: form({}, { name: "a.html", body: html("x") }) } : {}),
    });
    expect([route.method, path, res.status]).toEqual([route.method, path, 404]);
  }
  expect(snapshot(p)).toEqual(before);
}

test.each(badIds)("the id %j names nothing, in every place of a path", async (id) => {
  await expectNotFound((pattern) => pattern.replace(":id", id).replace(":vid", String(site.v1)).replace(":uid", id));
  await expectNotFound((pattern) => (pattern.includes(":vid") ? pattern.replace(":id", String(site.id)).replace(":vid", id) : pattern));
});

test("another site's version id", async () => {
  await expectNotFound((pattern) => (pattern.includes(":vid") ? pattern.replace(":id", String(site.id)).replace(":vid", String(other.v1)) : pattern));
});

test("a deleted site's id", async () => {
  await expectNotFound((pattern) => pattern.replace(":id", String(gone.id)).replace(":vid", String(gone.v1)));
});
