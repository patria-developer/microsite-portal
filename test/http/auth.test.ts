import { afterAll, beforeAll, expect, setDefaultTimeout, spyOn, test } from "bun:test";
import { resolve } from "node:path";
import { startPortal, type Portal } from "./harness";
import { act, all, db, getPage, one } from "./helpers";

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
  const changed = await change(m, m.password, "a new long password", "203.0.113.3");
  expect(changed.status).toBe(303);
  const after = await getPage(p, changed.headers.get("location")!, m);
  expect(after).toContain("Your password was changed.");
  expect(await getPage(p, "/account", m)).not.toContain("Your password was changed.");
  expect(all(p, "SELECT detail FROM activity WHERE action = 'password-changed' AND actor_email = ?", m.email)).toEqual([{ detail: m.email }]);
});

test("the changed sentence needs a change of this account in the last 60 seconds, not only the address", async () => {
  const m = await p.addMember({ canPrepare: false, canPublish: false });
  const other = await p.addMember({ canPrepare: false, canPublish: false });
  const shown = async (who: { cookie: string }) => (await getPage(p, "/account?changed=1", who)).includes("Your password was changed.");
  expect(await shown(m)).toBe(false);
  expect((await change(m, m.password, "a new long password", "203.0.113.4")).status).toBe(303);
  expect([await shown(m), await shown(other)]).toEqual([true, false]);
  db(p, (d) => d.query("UPDATE activity SET at = at - 61 WHERE action = 'password-changed' AND detail = ?").run(m.email));
  expect(await shown(m)).toBe(false);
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

test("a blocked sign-in computes no hash; an unknown email is checked against the dummy hash once", async () => {
  const verify = spyOn(Bun.password, "verify");
  try {
    expect((await signIn("nobody@example.test", "x", "203.0.113.10")).status).toBe(401);
    expect((await signIn("someone-else@example.test", "y", "203.0.113.10")).status).toBe(401);
    expect(verify).toHaveBeenCalledTimes(2);
    const [first, second] = verify.mock.calls.map((c) => String(c[1]));
    expect(first).toStartWith("$argon2");
    expect(second).toBe(first!);
    expect(all(p, "SELECT 1 FROM users WHERE password_hash = ?", first!)).toEqual([]);
    for (let i = 0; i < 8; i++) await signIn("nobody@example.test", "x", "203.0.113.10");
    verify.mockClear();
    expect((await signIn(p.owner.email, p.owner.password, "203.0.113.10")).status).toBe(429);
    expect(verify).not.toHaveBeenCalled();
  } finally {
    verify.mockRestore();
  }
});

const otherPassword = (id: number) => db(p, (d) => d.query("UPDATE users SET password_hash = 'set meanwhile' WHERE id = ?").run(id));
const hashOf = (id: number) => one<{ h: string }>(p, "SELECT password_hash AS h FROM users WHERE id = ?", id).h;

test("a password changed while the sign-in hash is computed is refused", async () => {
  const m = await p.addMember({ canPrepare: false, canPublish: false });
  const sessions = () => all(p, "SELECT token_hash FROM sessions WHERE user_id = ?", m.id);
  const before = sessions();
  const real = Bun.password.verify.bind(Bun.password);
  const verify = spyOn(Bun.password, "verify").mockImplementation(async (password, hash) => {
    const right = await real(password, hash);
    otherPassword(m.id);
    return right;
  });
  try {
    expect((await signIn(m.email, m.password, "203.0.113.11")).status).toBe(401);
  } finally {
    verify.mockRestore();
  }
  expect(sessions()).toEqual(before);
});

test("a password changed while the new hash is computed is not overwritten", async () => {
  const m = await p.addMember({ canPrepare: false, canPublish: false });
  const real = Bun.password.hash.bind(Bun.password);
  const hash = spyOn(Bun.password, "hash").mockImplementation(async (password) => {
    const made = await real(password);
    otherPassword(m.id);
    return made;
  });
  try {
    const res = await change(m, m.password, "a new long password", "203.0.113.12");
    expect(res.status).toBe(422);
    expect(await res.text()).toContain("The current password is not right.");
  } finally {
    hash.mockRestore();
  }
  expect(hashOf(m.id)).toBe("set meanwhile");
});
