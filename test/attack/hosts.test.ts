import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from "bun:test";
import { classifyHost } from "../../src/rules/hosts";
import { startPortal, type Portal } from "../http/harness";
import { raw } from "../http/helpers";
import { hosts } from "./corpus";

setDefaultTimeout(60_000);
let p: Portal;
beforeAll(async () => {
  p = await startPortal();
});
afterAll(() => p?.stop());

describe.each(hosts)("Host %j", (host, kind) => {
  test(`is ${kind}`, () => {
    // Two headers reach the application joined by a comma.
    expect(classifyHost(host.replace("\r\nHost: ", ", "), "example.test").kind).toBe(kind);
  });

  test("gets an answer that is no server error", async () => {
    for (const path of ["/", "/login"]) {
      const { status } = await raw(p.port, `GET ${path} HTTP/1.1\r\nHost: ${host}\r\nConnection: close\r\n\r\n`);
      expect(status).toBeGreaterThanOrEqual(200);
      expect(status).toBeLessThan(500);
      if (kind === "unknown") expect([400, 404]).toContain(status);
    }
  });
});

test("no Host at all, as HTTP/1.0 allows, is no server error", async () => {
  expect([400, 404]).toContain((await raw(p.port, "GET / HTTP/1.0\r\n\r\n")).status);
});
