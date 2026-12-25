import { afterAll, beforeAll, expect, setDefaultTimeout, test } from "bun:test";
import { startPortal, type Portal } from "./harness";
import { addVersion, all, createSite, getPage, html, liveSite, one, publish, snapshot } from "./helpers";

setDefaultTimeout(60_000);
let p: Portal;
beforeAll(async () => {
  p = await startPortal();
});
afterAll(() => p?.stop());

const served = async (name: string) => (await p.site(name, "/")).text();

test("publish switches the live version, restore goes back, and the buttons say which is which", async () => {
  const site = await liveSite(p);
  const v2 = await addVersion(p, site, "v2");
  const v3 = await addVersion(p, site, "v3");
  expect((await publish(p, site, v3)).status).toBe(303);
  expect(await served(site.name)).toBe(html(`${site.name} v3`));

  // v1 was live, v2 never was.
  const page = await getPage(p, `/sites/${site.id}`);
  expect(page.match(/>Restore</g)).toHaveLength(1);
  expect(page.match(/>Publish</g)).toHaveLength(1);
  expect(page).toContain("Live, version 3");

  const firstPublished = one<{ at: number }>(p, "SELECT published_at AS at FROM versions WHERE id = ?", site.v1).at;
  await publish(p, site, site.v1);
  await publish(p, site, v2);
  expect(one<{ at: number }>(p, "SELECT published_at AS at FROM versions WHERE id = ?", site.v1).at).toBe(firstPublished);
  expect(
    all<{ action: string; detail: string }>(p, "SELECT action, detail FROM activity WHERE site_id = ? AND action IN ('published','restored') ORDER BY id", site.id),
  ).toEqual([
    { action: "published", detail: "v1" },
    { action: "published", detail: "v3" },
    { action: "restored", detail: "v1" },
    { action: "published", detail: "v2" },
  ]);
});

test("publishing what is already live changes nothing and logs nothing", async () => {
  const site = await liveSite(p);
  const before = snapshot(p);
  expect((await publish(p, site, site.v1)).status).toBe(303);
  expect(snapshot(p)).toEqual(before);
});

test("a version of another site is not found", async () => {
  const site = await liveSite(p);
  const other = await createSite(p);
  const before = snapshot(p);
  expect((await publish(p, site, other.v1)).status).toBe(404);
  expect(snapshot(p)).toEqual(before);
});
