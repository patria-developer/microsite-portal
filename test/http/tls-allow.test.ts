import { afterAll, beforeAll, expect, setDefaultTimeout, test } from "bun:test";
import { startPortal, type Portal } from "./harness";
import { act, liveSite } from "./helpers";

setDefaultTimeout(60_000);
let p: Portal;
beforeAll(async () => {
  p = await startPortal();
});
afterAll(() => p?.stop());

const ask = async (query: string, headers: Record<string, string> = {}) =>
  (await fetch(`http://127.0.0.1:${p.port}/internal/tls-allow${query}`, { headers, redirect: "manual" })).status;

test("200 for the admin host and existing names, online or offline; 404 otherwise", async () => {
  const site = await liveSite(p);
  expect(await ask("?domain=portal.example.test")).toBe(200);
  expect(await ask(`?domain=${site.name}.example.test`)).toBe(200);
  await act(p, `/sites/${site.id}/offline`);
  expect(await ask(`?domain=${site.name.toUpperCase()}.EXAMPLE.TEST`)).toBe(200);
  for (const query of ["", "?domain=", "?domain=nothing.example.test", "?domain=example.test", "?name=portal.example.test"]) {
    expect([query, await ask(query)]).toEqual([query, 404]);
  }
});

test("asked through the proxy it is 404", async () => {
  expect(await ask("?domain=portal.example.test", { "x-forwarded-for": "203.0.113.9" })).toBe(404);
  expect(await ask("?domain=portal.example.test", { "x-forwarded-for": "" })).toBe(404);
});
