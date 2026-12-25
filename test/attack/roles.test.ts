// Sessions that must not count. Every route against every actor is test/http/roles.test.ts.
import { afterAll, beforeAll, expect, setDefaultTimeout, test } from "bun:test";
import { randomBytes } from "node:crypto";
import { startPortal, type Portal } from "../http/harness";
import { act, db, liveSite, addVersion, snapshot } from "../http/helpers";

setDefaultTimeout(60_000);
let p: Portal;
beforeAll(async () => {
  p = await startPortal();
});
afterAll(() => p?.stop());

const sessions: [what: string, cookie: () => Promise<string>][] = [
  ["random", async () => `__Host-portal_session=${randomBytes(32).toString("base64url")}`],
  [
    "expired",
    async () => {
      const m = await p.addMember({ canPrepare: true, canPublish: true });
      db(p, (d) => d.query("UPDATE sessions SET expires_at = 1 WHERE user_id = ?").run(m.id));
      return m.cookie;
    },
  ],
  [
    "of a removed member",
    async () => {
      const m = await p.addMember({ canPrepare: true, canPublish: true });
      await act(p, `/team/${m.id}/remove`);
      return m.cookie;
    },
  ],
];

test.each(sessions)("a session cookie that is %s is no session", async (_what, cookie) => {
  const site = await liveSite(p);
  const v2 = await addVersion(p, site);
  const stale = { cookie: await cookie() };
  const before = snapshot(p);
  const res = await act(p, `/sites/${site.id}/versions/${v2}/publish`, stale);
  expect([res.status, res.headers.get("location")]).toEqual([303, "/login"]);
  expect((await p.admin("/", stale)).status).toBe(303);
  expect(snapshot(p)).toEqual(before);
});

test("a permission taken away between two clicks counts at the second", async () => {
  const site = await liveSite(p);
  const v2 = await addVersion(p, site);
  const m = await p.addMember({ canPrepare: false, canPublish: true });
  expect((await act(p, `/sites/${site.id}/versions/${v2}/publish`, m)).status).toBe(303);
  await p.admin(`/team/${m.id}`, { cookie: p.owner.cookie, body: new URLSearchParams() , method: "POST" });
  expect((await act(p, `/sites/${site.id}/versions/${site.v1}/publish`, m)).status).toBe(403);
});
