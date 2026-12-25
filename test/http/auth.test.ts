import { afterAll, beforeAll, expect, setDefaultTimeout, test } from "bun:test";
import { resolve } from "node:path";
import { startPortal, type Portal } from "./harness";
import { act, all, db, one } from "./helpers";

setDefaultTimeout(60_000);
let p: Portal;
beforeAll(async () => {
  p = await startPortal();
});
afterAll(() => p?.stop());

const signIn = (email: string, password: string, from: string) =>
  p.admin("/login", { body: new URLSearchParams({ email, password }), headers: { "x-forwarded-for": from } });
const change = (who: { cookie: string }, current_password: string, new_password: string, from: string) =>
  p.admin("/account/password", {
    cookie: who.cookie,
    body: new URLSearchParams({ current_password, new_password }),
    headers: { "x-forwarded-for": from },
  });

test("a wrong email or password is one message; signing in is logged", async () => {
  for (const [email, password] of [["nobody@example.test", "x"], [p.owner.email, "wrong password"]] as const) {
    const res = await signIn(email, password, "203.0.113.1");
    expect([res.status, res.headers.get("set-cookie")]).toEqual([401, null]);
    expect(await res.text()).toContain("Wrong email or password.");
  }
  const res = await signIn(`  ${p.owner.email.toUpperCase()} `, p.owner.password, "203.0.113.1");
  expect([res.status, res.headers.get("location")]).toEqual([303, "/"]);
  expect(one<{ n: number }>(p, "SELECT count(*) AS n FROM activity WHERE action = 'signed-in'").n).toBeGreaterThan(1);
});

test("GET /login while signed in goes home, sign-out ends the session", async () => {
  expect((await p.admin("/login", { cookie: p.owner.cookie })).status).toBe(303);
  const cookie = await p.signIn(p.owner.email, p.owner.password);
  const res = await act(p, "/logout", { cookie });
  expect([res.status, res.headers.get("location")]).toEqual([303, "/login"]);
  expect(res.headers.get("set-cookie")).toContain("Max-Age=0");
  expect((await p.admin("/", { cookie })).status).toBe(303);
  expect((await p.admin("/", { cookie: p.owner.cookie })).status).toBe(200);
});

test("expired sessions are deleted at the next sign-in", async () => {
  db(p, (d) => d.run("INSERT INTO sessions (token_hash, user_id, expires_at) VALUES ('old', 1, 1)"));
  await p.signIn(p.owner.email, p.owner.password);
  expect(all(p, "SELECT 1 FROM sessions WHERE token_hash = 'old'")).toEqual([]);
});

test("a wrong current password counts as a failed attempt", async () => {
  const m = await p.addMember({ canPrepare: false, canPublish: false });
  const from = "203.0.113.2";
  for (let i = 0; i < 10; i++) {
    const res = await change(m, "not the password", "a new long password", from);
    expect(res.status).toBe(422);
    expect(await res.text()).toContain("The current password is not right.");
  }
  expect((await change(m, m.password, "a new long password", from)).status).toBe(429);
  const blocked = await signIn(m.email, m.password, from);
  expect(blocked.status).toBe(429);
  expect(await blocked.text()).toContain("Too many failed sign-ins. Try again in 15 minutes.");
});

test("a new password that breaks the length rule is refused; a good one is logged", async () => {
  const m = await p.addMember({ canPrepare: false, canPublish: false });
  const short = await change(m, m.password, "short", "203.0.113.3");
  expect(short.status).toBe(422);
  expect(await short.text()).toContain("Use a password of 10 to 200 characters.");
  expect((await change(m, m.password, "a new long password", "203.0.113.3")).status).toBe(303);
  expect(all(p, "SELECT detail FROM activity WHERE action = 'password-changed' AND actor_email = ?", m.email)).toEqual([{ detail: m.email }]);
});

const cli = async (email: string, password: string, dataDir = p.dataDir) => {
  const run = Bun.spawn([process.execPath, resolve(import.meta.dir, "../../src/cli.ts"), "set-password", email], {
    env: { ...process.env, DATA_DIR: dataDir, NEW_PASSWORD: password },
    stdout: "pipe",
    stderr: "pipe",
  });
  return { code: await run.exited, error: await new Response(run.stderr).text() };
};

test("the command line sets a password while the server runs, and ends that account's sessions", async () => {
  const m = await p.addMember({ canPrepare: false, canPublish: false });
  expect((await cli(m.email, "set on the command line")).code).toBe(0);
  expect((await p.admin("/", { cookie: m.cookie })).status).toBe(303);
  await p.signIn(m.email, "set on the command line");
  expect(one(p, "SELECT actor_email AS actor, detail FROM activity WHERE actor_email = 'command line'")).toEqual({
    actor: "command line",
    detail: m.email,
  });
});

test("the command line refuses with a message and a non-zero exit", async () => {
  const unknown = await cli("nobody@example.test", "a long enough password");
  expect([unknown.code, unknown.error]).toEqual([1, expect.stringContaining("nobody@example.test")]);
  const short = await cli(p.owner.email, "short");
  expect([short.code, short.error]).toEqual([1, expect.stringContaining("Use a password of 10 to 200 characters.")]);
  const nowhere = await cli(p.owner.email, "a long enough password", resolve(p.dataDir, "nowhere"));
  expect([nowhere.code, nowhere.error]).toEqual([1, expect.stringContaining("no portal database")]);
});
