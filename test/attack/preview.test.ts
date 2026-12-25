import { afterAll, beforeAll, expect, setDefaultTimeout, spyOn, test } from "bun:test";
import { rmSync } from "node:fs";
import { join } from "node:path";
import { readPreviewToken, signPreviewToken } from "../../src/rules/previewLink";
import { startPortal, type Portal } from "../http/harness";
import { act, createSite, html, liveSite, one, raw, type Made } from "../http/helpers";
import { tokenChanges } from "./corpus";

setDefaultTimeout(60_000);
const BAD = "This preview link is not valid or has expired. Ask your team for a new one.";
const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";

let p: Portal;
let site: Made;
let secret: Uint8Array;
let token: string;
const now = () => Math.floor(Date.now() / 1000);
beforeAll(async () => {
  p = await startPortal();
  site = await createSite(p, "draft-site");
  secret = Buffer.from(one<{ value: string }>(p, "SELECT value FROM settings WHERE key = 'preview_key'").value, "hex");
  token = signPreviewToken(secret, { versionId: site.v1, expiresAt: now() + 3600 });
});
afterAll(() => p?.stop());

/** Raw, so that dots and escapes in the path arrive as written. */
const open = (name: string, path: string) =>
  raw(p.port, `GET ${path} HTTP/1.1\r\nHost: ${name}.example.test\r\nConnection: close\r\n\r\n`);

test("the valid link opens the draft", async () => {
  expect(await open(site.name, `/__preview/${token}`)).toEqual({ status: 200, body: html("draft-site v1") });
});

test.each(tokenChanges)("changed: %s", async (_what, change) => {
  const [id, expires, signature] = token.split(".") as [string, string, string];
  const changed = change(id, expires, signature);
  expect(readPreviewToken(secret, changed, now())).toBeNull();
  const res = await open(site.name, `/__preview/${changed}`);
  expect(res.status).toBe(404);
  expect(res.body).not.toContain("draft-site v1");
});

test("every changed character of the signature is refused, the last one to every other letter", async () => {
  const start = token.lastIndexOf(".") + 1;
  const changed = (at: number, c: string) => token.slice(0, at) + c + token.slice(at + 1);
  const tries = [
    ...[...token.slice(start, -1)].map((c, i) => changed(start + i, c === "A" ? "B" : "A")),
    ...[...ALPHABET].filter((c) => c !== token.at(-1)).map((c) => changed(token.length - 1, c)),
  ];
  for (const t of tries) {
    const res = await p.site(site.name, `/__preview/${t}`);
    expect([t, res.status]).toEqual([t, 404]);
  }
});

test("expired, signed with another key, without a token, on the admin host", async () => {
  for (const path of [
    `/__preview/${signPreviewToken(secret, { versionId: site.v1, expiresAt: now() })}`,
    `/__preview/${signPreviewToken(new Uint8Array(32), { versionId: site.v1, expiresAt: now() + 3600 })}`,
    "/__preview/",
  ]) {
    const res = await p.site(site.name, path);
    expect([path, res.status]).toEqual([path, 404]);
    expect(await res.text()).toContain(BAD);
  }
  expect((await p.admin(`/__preview/${token}`, { cookie: p.owner.cookie })).status).toBe(404);
});

test("the token of one site opens nothing on another", async () => {
  const other = await liveSite(p);
  const res = await p.site(other.name, `/__preview/${token}`);
  expect(res.status).toBe(404);
  expect(await res.text()).toContain(BAD);
});

test("a deleted site's token stays dead, also when the name is used again", async () => {
  const old = await createSite(p, "reused");
  const path = `/__preview/${signPreviewToken(secret, { versionId: old.v1, expiresAt: now() + 3600 })}`;
  await act(p, `/sites/${old.id}/delete`);
  expect((await p.site(old.name, path)).status).toBe(404);
  const next = await createSite(p, "reused");
  expect(next.v1).toBeGreaterThan(old.v1);
  expect((await p.site(old.name, path)).status).toBe(404);
});

test("a version file missing on disk is the preview 404 and one line in the server log", async () => {
  const lost = await createSite(p);
  rmSync(join(p.dataDir, "sites", String(lost.id), `${lost.v1}.html`));
  const log = spyOn(console, "error").mockImplementation(() => {});
  try {
    const res = await p.site(lost.name, `/__preview/${signPreviewToken(secret, { versionId: lost.v1, expiresAt: now() + 3600 })}`);
    expect(res.status).toBe(404);
    expect(await res.text()).toContain(BAD);
    expect(log).toHaveBeenCalledTimes(1);
  } finally {
    log.mockRestore();
  }
});
