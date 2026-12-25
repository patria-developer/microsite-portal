import { afterAll, beforeAll, expect, setDefaultTimeout, test } from "bun:test";
import { MB } from "../../src/rules/upload";
import { startPortal, type Portal } from "./harness";
import { all, getPage, snapshot } from "./helpers";

setDefaultTimeout(60_000);
let p: Portal;
beforeAll(async () => {
  p = await startPortal();
});
afterAll(() => p?.stop());

const save = (max_upload_mb: string) => p.admin("/settings", { cookie: p.owner.cookie, body: new URLSearchParams({ max_upload_mb }) });

test("the limit is shown, saved and logged once per change", async () => {
  expect(await getPage(p, "/settings")).toContain('value="5"');
  expect((await save("7")).status).toBe(303);
  expect((await save("7")).status).toBe(303);
  expect(await getPage(p, "/settings")).toContain('value="7"');
  expect(await getPage(p, "/sites/new")).toContain("up to 7 MB");
  expect(all(p, "SELECT value FROM settings WHERE key = 'max_upload_bytes'")).toEqual([{ value: String(7 * MB) }]);
  expect(all(p, "SELECT detail FROM activity WHERE action = 'limit-changed'")).toEqual([{ detail: "7 MB" }]);
});

test("anything else than 1 to 50 is refused and changes nothing", async () => {
  const before = snapshot(p);
  for (const bad of ["0", "51", "2.5", "", "ten"]) {
    const res = await save(bad);
    expect([bad, res.status]).toEqual([bad, 422]);
    expect(await res.text()).toContain("The limit must be a whole number from 1 to 50 MB.");
  }
  expect(snapshot(p)).toEqual(before);
});
