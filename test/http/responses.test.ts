// What every response carries, whatever its status, and what a failure shows.
import { afterAll, beforeAll, expect, setDefaultTimeout, spyOn, test } from "bun:test";
import { startPortal, type Portal } from "./harness";
import { db, liveSite, type Made } from "./helpers";

setDefaultTimeout(60_000);
let p: Portal;
let site: Made;
beforeAll(async () => {
  p = await startPortal();
  site = await liveSite(p, "headers");
});
afterAll(() => p?.stop());

test("every admin response carries the headers, whatever its status", async () => {
  const member = await p.addMember({ canPrepare: false, canPublish: false });
  const sent = [
    [200, await p.admin("/", { cookie: p.owner.cookie })],
    [403, await p.admin("/team", { cookie: member.cookie })],
    [404, await p.admin("/nope")],
    [405, await p.admin("/logout")],
    [422, await p.admin("/settings", { cookie: p.owner.cookie, body: new URLSearchParams({ max_upload_mb: "0" }) })],
    [200, await p.admin("/assets/app.css")],
  ] as const;
  for (const [status, res] of sent) {
    expect(res.status).toBe(status);
    const css = res.url.endsWith(".css");
    expect([
      status,
      res.headers.get("content-security-policy"),
      res.headers.get("cross-origin-resource-policy"),
      res.headers.get("x-content-type-options"),
      res.headers.get("referrer-policy"),
      res.headers.get("cache-control"),
    ]).toEqual([
      status,
      "default-src 'self'; frame-ancestors 'none'; form-action 'self'; base-uri 'none'",
      "same-origin",
      "nosniff",
      "same-origin",
      css ? "max-age=10, stale-while-revalidate=604800" : "no-store",
    ]);
  }
});

/** Makes every read of the sites table fail, so that handling a request throws. */
async function broken(run: () => Promise<void>) {
  const log = spyOn(console, "error").mockImplementation(() => {});
  db(p, (d) => d.run("ALTER TABLE sites RENAME TO sites_away"));
  try {
    await run();
    expect(log).toHaveBeenCalled();
  } finally {
    db(p, (d) => d.run("ALTER TABLE sites_away RENAME TO sites"));
    log.mockRestore();
  }
}
const leaks = /sites_away|no such table|SQLite|src[\\/]|\.ts\b|\n\s+at /i;

test("every answer on a site host says nosniff, a 405 and a 500 too", async () => {
  const sent = [
    [200, await p.site(site.name, "/")],
    [404, await p.site(site.name, "/nope")],
    [405, await p.site(site.name, "/", { method: "POST" })],
  ] as const;
  await broken(async () => {
    const failed = await p.site(site.name, "/");
    for (const [status, res] of [...sent, [500, failed] as const]) {
      expect([status, res.status, res.headers.get("x-content-type-options")]).toEqual([status, status, "nosniff"]);
    }
  });
});

test("a request whose handling throws shows no stack, path or source", () =>
  broken(async () => {
    const admin = await p.admin("/", { cookie: p.owner.cookie });
    const page = await admin.text();
    expect(admin.status).toBe(500);
    expect(page).toContain("Something went wrong. Nothing was changed.");
    expect(page).not.toMatch(leaks);
    const visitor = await p.site(site.name, "/");
    expect([visitor.status, await visitor.text()]).toEqual([500, "Something went wrong."]);
  }));

test("the server never runs in development mode, and cuts no body below 1 GiB", async () => {
  const serve = spyOn(Bun, "serve");
  try {
    await (await startPortal()).stop();
    expect(serve.mock.calls[0]![0]).toMatchObject({ development: false, maxRequestBodySize: 1024 ** 3 });
  } finally {
    serve.mockRestore();
  }
});
