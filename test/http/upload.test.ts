import { afterAll, beforeAll, expect, setDefaultTimeout, test } from "bun:test";
import { MB, tooLargeMessage } from "../../src/rules/upload";
import { startPortal, type Portal, type Req } from "./harness";
import { addVersion, all, expectFilesToMatchRows, form, html, liveSite, snapshot } from "./helpers";

setDefaultTimeout(60_000);
let p: Portal;
beforeAll(async () => {
  p = await startPortal();
});
afterAll(() => p?.stop());

const big = (n: number) => {
  const b = new Uint8Array(n).fill(97);
  b.set(new TextEncoder().encode("<html>"));
  return b;
};

test("an accepted file becomes the next draft; the live page does not change", async () => {
  const site = await liveSite(p);
  await addVersion(p, site, "v2");
  await addVersion(p, site, "v3");
  expect(all(p, "SELECT number, published_at IS NULL AS draft FROM versions WHERE site_id = ? ORDER BY number", site.id)).toEqual([
    { number: 1, draft: 0 },
    { number: 2, draft: 1 },
    { number: 3, draft: 1 },
  ]);
  expect(await (await p.site(site.name, "/")).text()).toBe(html(`${site.name} v1`));
  expectFilesToMatchRows(p);
});

test("the check and the body reader say the same thing, limit included", async () => {
  const site = await liveSite(p);
  const before = snapshot(p);
  // One byte over is refused by the check; far over never gets past the reader.
  for (const size of [5 * MB + 1, 6 * MB]) {
    const res = await p.admin(`/sites/${site.id}/versions`, { cookie: p.owner.cookie, body: form({}, { name: "a.html", body: big(size) }) });
    expect([size, res.status]).toEqual([size, 422]);
    const page = await res.text();
    expect(page).toContain(tooLargeMessage(5 * MB));
    expect(page).toContain("Choose the file again.");
  }
  const created = await p.admin("/sites", { cookie: p.owner.cookie, body: form({ title: "Big", name: "big" }, { name: "a.html", body: big(6 * MB) }) });
  expect(created.status).toBe(422);
  const form422 = await created.text();
  expect(form422).toContain(tooLargeMessage(5 * MB));
  expect(form422).toContain("Choose the file again.");
  expect(snapshot(p)).toEqual(before);
});

test("a body that is not a form gets the 400 page", async () => {
  const site = await liveSite(p);
  const bad: Req[] = [
    { body: "x", headers: { "content-type": "text/plain" } },
    { method: "POST" },
  ];
  for (const req of bad) {
    const res = await p.admin(`/sites/${site.id}/versions`, { cookie: p.owner.cookie, ...req });
    expect(res.status).toBe(400);
    expect(await res.text()).toContain("The portal could not read this form. Go back and send it again.");
  }
});

test("a small form over 64 KB is refused unread", async () => {
  const res = await p.admin("/settings", { cookie: p.owner.cookie, body: new URLSearchParams({ max_upload_mb: "6", more: "a".repeat(70_000) }) });
  expect(res.status).toBe(400);
  expect(all(p, "SELECT * FROM settings WHERE key = 'max_upload_bytes'")).toEqual([]);
});

test("a refused upload is said at the top of the site page, above the versions", async () => {
  const site = await liveSite(p);
  const res = await p.admin(`/sites/${site.id}/versions`, { cookie: p.owner.cookie, body: form({}, { name: "a.txt", body: "x" }) });
  const page = await res.text();
  const at = page.indexOf("is not an .html file.");
  expect(at).toBeGreaterThan(0);
  expect(at).toBeLessThan(page.indexOf("Versions"));
});
