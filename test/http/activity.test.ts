import { afterAll, beforeAll, expect, setDefaultTimeout, test } from "bun:test";
import { startPortal, type Portal } from "./harness";
import { db, getPage, liveSite } from "./helpers";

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

test("past the first page there is no more activity, filtered or not", async () => {
  const past = await getPage(p, "/activity?page=9999");
  expect(past).toContain("No more activity.");
  expect(past).not.toContain("Nothing matches this filter.");
  const filtered = await getPage(p, "/activity?page=3&action=published");
  expect(filtered).toContain("No more activity.");
  expect(filtered).not.toContain("Nothing matches this filter.");
  const empty = await startPortal();
  try {
    db(empty, (d) => d.run("DELETE FROM activity"));
    expect(await getPage(empty, "/activity")).toContain("No activity yet.");
  } finally {
    await empty.stop();
  }
});

test("actions are shown in words; the filter still works by the stored code", async () => {
  const site = await liveSite(p, "worded");
  db(p, (d) => d.query("INSERT INTO activity (at, actor_email, action, detail) VALUES (1, 'a@example.test', 'mystery-code', 'odd')").run());
  const log = await getPage(p, "/activity");
  for (const want of ["<td>Created the site</td>", "<td>mystery-code</td>", '<option value="site-created">Created the site</option>']) {
    expect(log).toContain(want);
  }
  for (const code of [">signed-in<", ">site-created<", ">published<"]) expect(log).not.toContain(code);
  const page = await getPage(p, `/sites/${site.id}`);
  expect(page).toContain('<span class="log-what">Created the site</span>');
  expect(page).not.toContain(">site-created<");
  expect(await getPage(p, "/activity?action=signed-in")).toContain("<td>Signed in</td>");
  const filtered = await getPage(p, "/activity?action=site-created");
  expect(filtered).toContain('<option value="site-created" selected="">');
  expect(filtered).toContain("<td>Created the site</td>");
  expect(filtered).not.toContain("<td>Signed in</td>");
});
