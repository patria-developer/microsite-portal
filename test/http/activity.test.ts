import { afterAll, beforeAll, expect, setDefaultTimeout, test } from "bun:test";
import { startPortal, type Portal } from "./harness";
import { db, getPage } from "./helpers";

setDefaultTimeout(60_000);
let p: Portal;
beforeAll(async () => {
  p = await startPortal();
  db(p, (d) => {
    const add = d.query("INSERT INTO activity (at, actor_email, action, site_id, site_name, detail) VALUES (?, ?, 'published', 1, ?, ?)");
    d.transaction(() => {
      for (let i = 1; i <= 150; i++) add.run(i, "a@example.test", "festival", `row-${i}.`);
    })();
  });
});
afterAll(() => p?.stop());

const rows = async (query: string) => [...(await getPage(p, `/activity${query}`)).matchAll(/row-(\d+)\./g)].map((m) => Number(m[1]));

test("newest first, 100 rows a page", async () => {
  const first = await rows("?action=published");
  expect([first.length, first[0], first.at(-1)]).toEqual([100, 150, 51]);
  const second = await rows("?action=published&page=2");
  expect([second.length, second[0], second.at(-1)]).toEqual([50, 50, 1]);
});

test("filters by text and by action; an unknown value falls back", async () => {
  expect(await rows("?q=ROW-150.")).toEqual([150]);
  expect(await rows("?q=festival&action=published&page=2")).toHaveLength(50);
  expect(await rows("?action=nonsense&page=-1")).toHaveLength(100);
  expect(await getPage(p, "/activity?q=%25")).toContain("Nothing matches this filter.");
  expect(await getPage(p, "/activity?action=restored")).toContain("Nothing matches this filter.");
});
