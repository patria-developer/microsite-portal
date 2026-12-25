import { afterAll, beforeAll, expect, setDefaultTimeout, test } from "bun:test";
import { startPortal, type Portal } from "./harness";
import { act, all, getPage, one, snapshot } from "./helpers";

setDefaultTimeout(60_000);
let p: Portal;
beforeAll(async () => {
  p = await startPortal();
});
afterAll(() => p?.stop());

const post = (path: string, fields: Record<string, string>) => p.admin(path, { cookie: p.owner.cookie, body: new URLSearchParams(fields) });

test("a team of one says so", async () => {
  const page = await getPage(p, "/team");
  expect(page).toContain("No members yet.");
  expect(page).toContain("Owner, all permissions");
});

test("adding, changing and removing a member", async () => {
  const m = await p.addMember({ canPrepare: true, canPublish: false });
  expect((await post(`/team/${m.id}`, { can_publish: "1" })).status).toBe(303);
  expect(one(p, "SELECT can_prepare, can_publish FROM users WHERE id = ?", m.id)).toEqual({ can_prepare: 0, can_publish: 1 });
  await post(`/team/${m.id}`, { can_publish: "1" });
  expect((await act(p, `/team/${m.id}/remove`)).status).toBe(303);
  expect(all(p, "SELECT 1 FROM sessions WHERE user_id = ?", m.id)).toEqual([]);
  expect((await p.admin("/", { cookie: m.cookie })).status).toBe(303);
  expect(all<{ action: string }>(p, "SELECT action FROM activity WHERE action LIKE 'member-%' ORDER BY id").map((r) => r.action)).toEqual([
    "member-added",
    "member-changed",
    "member-removed",
  ]);
  expect((await act(p, `/team/${m.id}/remove`)).status).toBe(404);
});

test("refusals keep the typed email and change nothing", async () => {
  const m = await p.addMember({ canPrepare: false, canPublish: false });
  const before = snapshot(p);
  const cases: [string, Record<string, string>, string][] = [
    ["/team", { email: m.email.toUpperCase(), password: "0123456789" }, `“${m.email.toUpperCase()}” is already on the team.`],
    ["/team", { email: "nobody", password: "0123456789" }, "Enter a valid email address."],
    ["/team", { email: "new@example.test", password: "short" }, "Use a password of 10 to 200 characters."],
    [`/team/${p.owner.id}`, { can_prepare: "1" }, "The owner cannot be changed or removed here."],
    [`/team/${p.owner.id}/remove`, {}, "The owner cannot be changed or removed here."],
  ];
  for (const [path, fields, message] of cases) {
    const res = await post(path, fields);
    expect([path, res.status]).toEqual([path, 422]);
    const page = await res.text();
    expect(page).toContain(message);
    if (path === "/team") expect(page).toContain(`value="${fields.email}"`);
  }
  expect(snapshot(p)).toEqual(before);
});

test("the list filters by email", async () => {
  await post("/team", { email: "findme@example.test", password: "0123456789" });
  const page = await getPage(p, "/team?q=FINDME");
  // Inside the table: the bar shows the owner's own address.
  const table = page.slice(page.indexOf("<table"), page.indexOf("</table>"));
  expect(table).toContain("findme@example.test");
  expect(table).not.toContain(p.owner.email);
  expect(await getPage(p, "/team?q=zzz")).toContain("Nothing matches this filter.");
});
