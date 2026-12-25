import { afterAll, beforeAll, expect, setDefaultTimeout, test } from "bun:test";
import { startPortal, type Portal } from "../http/harness";
import { liveSite, raw, type Made } from "../http/helpers";
import { sitePaths } from "./corpus";

setDefaultTimeout(60_000);
let p: Portal;
let site: Made;
beforeAll(async () => {
  p = await startPortal();
  site = await liveSite(p);
});
afterAll(() => p?.stop());

test.each(sitePaths)("%s %s on a site address", async (method, path, status) => {
  const res = await raw(p.port, `${method} ${path} HTTP/1.1\r\nHost: ${site.name}.example.test\r\nConnection: close\r\n\r\n`);
  expect(res.status).toBe(status);
  expect(res.body).not.toContain("SQLite format");
  if (status !== 200) expect(res.body).not.toContain(`${site.name} v1`);
});
