// Failures made on purpose, and several people at once.
import { afterAll, beforeAll, expect, setDefaultTimeout, spyOn, test } from "bun:test";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { startPortal, type Portal } from "../http/harness";
import { addVersion, all, db, expectFilesToMatchRows, form, html, liveSite, one, publish, snapshot } from "../http/helpers";

setDefaultTimeout(60_000);
let p: Portal;
beforeAll(async () => {
  p = await startPortal();
});
afterAll(() => p?.stop());

const nextId = (table: string) => one<{ seq: number }>(p, "SELECT seq FROM sqlite_sequence WHERE name = ?", table).seq + 1;
const upload = (siteId: number, mark = "new") =>
  p.admin(`/sites/${siteId}/versions`, { cookie: p.owner.cookie, body: form({}, { name: "a.html", body: html(mark) }) });
const create = (name: string, title = name) =>
  p.admin("/sites", { cookie: p.owner.cookie, body: form({ title, name }, { name: "a.html", body: html("x") }) });

async function quietly(run: () => Promise<void>) {
  const log = spyOn(console, "error").mockImplementation(() => {});
  try {
    await run();
  } finally {
    log.mockRestore();
  }
}

test("the place of the next version file is blocked by a folder", () =>
  quietly(async () => {
    const site = await liveSite(p);
    const blocker = join(p.dataDir, "sites", String(site.id), `${nextId("versions")}.html`);
    mkdirSync(blocker);
    const before = snapshot(p);
    expect((await upload(site.id)).status).toBe(500);
    expect(snapshot(p)).toEqual(before);
    rmSync(blocker, { recursive: true });
    expect((await upload(site.id)).status).toBe(303);
    expectFilesToMatchRows(p);
  }));

test("the place of the next site folder is blocked by a file", () =>
  quietly(async () => {
    await liveSite(p);
    const blocker = join(p.dataDir, "sites", String(nextId("sites")));
    const before = snapshot(p);
    writeFileSync(blocker, "in the way");
    expect((await create("blocked")).status).toBe(500);
    rmSync(blocker);
    expect(snapshot(p)).toEqual(before);
    expect((await create("blocked")).status).toBe(303);
  }));

test("the database fails after the file is written: no file stays", () =>
  quietly(async () => {
    const site = await liveSite(p);
    const folder = join(p.dataDir, "sites", String(nextId("sites")));
    db(p, (d) => d.run("CREATE TRIGGER broken BEFORE INSERT ON activity BEGIN SELECT RAISE(ABORT, 'on purpose'); END"));
    const before = snapshot(p);
    try {
      expect((await upload(site.id)).status).toBe(500);
      expect((await create("never")).status).toBe(500);
    } finally {
      db(p, (d) => d.run("DROP TRIGGER broken"));
    }
    expect(snapshot(p)).toEqual(before);
    expect(await Bun.file(folder).exists()).toBe(false);
    expect((await create("never")).status).toBe(303);
    expectFilesToMatchRows(p);
  }));

test("ten uploads to one site at once", async () => {
  const site = await liveSite(p);
  const sent = await Promise.all(Array.from({ length: 10 }, (_, i) => upload(site.id, `p${i}`)));
  expect(sent.map((r) => r.status)).toEqual(Array(10).fill(303));
  expect(all<{ number: number }>(p, "SELECT number FROM versions WHERE site_id = ? ORDER BY number", site.id).map((r) => r.number)).toEqual(
    [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
  );
  expectFilesToMatchRows(p);
});

test("two people create the same name at once", async () => {
  const sent = await Promise.all([create("twice", "One"), create("twice", "Two")]);
  expect(sent.map((r) => r.status).sort()).toEqual([303, 422]);
  expect(all(p, "SELECT id FROM sites WHERE name = 'twice'")).toHaveLength(1);
  expectFilesToMatchRows(p);
});

test("publishing back and forth while visitors load: each gets one whole version", async () => {
  const site = await liveSite(p);
  const v2 = await addVersion(p, site);
  const seen = new Set<string>();
  let switching = true;
  const visitors = Array.from({ length: 6 }, async () => {
    while (switching) seen.add(await (await p.site(site.name, "/")).text());
  });
  for (let i = 0; i < 30; i++) await publish(p, site, i % 2 ? site.v1 : v2);
  switching = false;
  await Promise.all(visitors);
  expect([...seen].sort()).toEqual([html(`${site.name} v1`), html(`${site.name} v2`)]);
});
