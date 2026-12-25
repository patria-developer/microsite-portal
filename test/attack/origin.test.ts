import { afterAll, beforeAll, expect, setDefaultTimeout, test } from "bun:test";
import { routes } from "../../src/admin/routes";
import { startPortal, type Portal } from "../http/harness";
import { addVersion, form, html, liveSite, snapshot } from "../http/helpers";
import { origins } from "./corpus";

setDefaultTimeout(60_000);
const REFUSED = "This request did not come from the portal. Open the portal and try again.";
let p: Portal;
let paths: string[];
beforeAll(async () => {
  p = await startPortal();
  const site = await liveSite(p);
  const v2 = await addVersion(p, site);
  const member = await p.addMember({ canPrepare: false, canPublish: false });
  paths = routes
    .filter((r) => r.method === "POST")
    .map((r) => r.pattern.replace(":id", String(site.id)).replace(":vid", String(v2)).replace(":uid", String(member.id)));
});
afterAll(() => p?.stop());

test.each(origins.map((o) => [o]))("Origin %j gets through on no POST route", async (origin) => {
  const before = snapshot(p);
  for (const path of paths) {
    const body =
      path === "/login"
        ? new URLSearchParams({ email: p.owner.email, password: p.owner.password })
        : form({ title: "x", name: "planted", max_upload_mb: "50", email: "x@example.test", password: "0123456789" }, { name: "a.html", body: html("x") });
    const res = await p.admin(path, { method: "POST", cookie: p.owner.cookie, body, origin });
    expect([path, res.status]).toEqual([path, 403]);
    expect(await res.text()).toContain(REFUSED);
    expect(res.headers.get("set-cookie")).toBeNull();
  }
  expect(snapshot(p)).toEqual(before);
  expect((await p.admin("/", { cookie: p.owner.cookie })).status).toBe(200);
});

test("a GET to a POST route does not act", async () => {
  const before = snapshot(p);
  for (const path of paths) {
    const res = await p.admin(path, { cookie: p.owner.cookie });
    // A few paths also have a page of their own; the rest refuse the method.
    const hasPage = routes.some((r) => r.method === "GET" && (r.pattern === path || (r.pattern === "/sites/:id/delete" && path.endsWith("/delete"))));
    expect([path, res.status]).toEqual([path, hasPage ? (path === "/login" ? 303 : 200) : 405]);
  }
  expect(snapshot(p)).toEqual(before);
});
