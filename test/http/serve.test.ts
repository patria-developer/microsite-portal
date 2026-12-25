import { afterAll, beforeAll, expect, setDefaultTimeout, spyOn, test } from "bun:test";
import { rmSync } from "node:fs";
import { join } from "node:path";
import { startPortal, type Portal } from "./harness";
import { act, createSite, html, liveSite, raw } from "./helpers";

setDefaultTimeout(60_000);
let p: Portal;
beforeAll(async () => {
  p = await startPortal();
});
afterAll(() => p?.stop());

test("a live site is served at / and /index.html, as it was uploaded", async () => {
  const site = await liveSite(p);
  for (const path of ["/", "/index.html", "/?x=1"]) {
    const res = await p.site(site.name, path);
    expect([path, res.status, await res.text()]).toEqual([path, 200, html(`${site.name} v1`)]);
    expect(res.headers.get("content-type")).toBe("text/html; charset=utf-8");
    expect(res.headers.get("cache-control")).toBe("no-cache");
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
    expect(res.headers.get("etag")).toMatch(/^"[0-9a-f]{64}"$/);
  }
  const etag = (await p.site(site.name, "/")).headers.get("etag")!;
  const cached = await p.site(site.name, "/", { headers: { "if-none-match": `"other", W/${etag}` } });
  expect([cached.status, await cached.text()]).toEqual([304, ""]);
});

test("unknown, unpublished and offline get the same uncached 404", async () => {
  const draft = await createSite(p);
  const offline = await liveSite(p);
  await act(p, `/sites/${offline.id}/offline`);
  const pages = [];
  for (const name of ["never-made", draft.name, offline.name]) {
    const res = await p.site(name, "/");
    expect([res.status, res.headers.get("cache-control"), res.headers.get("x-content-type-options")]).toEqual([404, "no-store", "nosniff"]);
    pages.push(await res.text());
  }
  expect(new Set(pages).size).toBe(1);
  expect(pages[0]).toContain("There is no site at this address.");
});

test("an unknown host gets a plain 404", async () => {
  const res = await raw(p.port, "GET / HTTP/1.1\r\nHost: other.example\r\nConnection: close\r\n\r\n");
  expect(res).toEqual({ status: 404, body: "Not found" });
});

test("a missing version file is a 404 and one line in the server log", async () => {
  const site = await liveSite(p);
  rmSync(join(p.dataDir, "sites", String(site.id), `${site.v1}.html`));
  const log = spyOn(console, "error").mockImplementation(() => {});
  try {
    const res = await p.site(site.name, "/");
    expect(res.status).toBe(404);
    expect(await res.text()).not.toContain(p.dataDir);
    expect(log).toHaveBeenCalledTimes(1);
    expect(String(log.mock.calls[0]![0])).toContain("Version file is missing");
  } finally {
    log.mockRestore();
  }
});
