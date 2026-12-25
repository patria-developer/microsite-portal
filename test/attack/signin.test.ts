import { afterAll, beforeAll, expect, setDefaultTimeout, test } from "bun:test";
import { startPortal, type Portal } from "../http/harness";

setDefaultTimeout(60_000);
let p: Portal;
beforeAll(async () => {
  p = await startPortal();
});
afterAll(() => p?.stop());

type Try = { right?: boolean; from: string; email?: string };
const attempt = ({ right, from, email }: Try) =>
  p.admin("/login", {
    body: new URLSearchParams({ email: email ?? p.owner.email, password: right ? p.owner.password : "wrong password" }),
    headers: { "x-forwarded-for": from },
  });
const wrong = (n: number, from: (i: number) => string) => Array.from({ length: n }, (_, i): Try => ({ from: from(i) }));

/** Attempts made one after another, and the status of the last. */
const sequences: [what: string, tries: Try[], last: number][] = [
  ["nine wrong, one right, two wrong", [...wrong(9, () => "192.0.2.1"), { right: true, from: "192.0.2.1" }, ...wrong(2, () => "192.0.2.1")], 429],
  ["a made-up first entry in X-Forwarded-For", [...wrong(10, (i) => `10.0.0.${i}, 192.0.2.2`), { right: true, from: "10.0.0.99, 192.0.2.2" }], 429],
  ["ten unknown emails count like wrong passwords", [...wrong(10, () => "192.0.2.3").map((t, i) => ({ ...t, email: `n${i}@example.test` })), { right: true, from: "192.0.2.3" }], 429],
  ["another address is not blocked", [{ right: true, from: "192.0.2.99" }], 303],
];

test.each(sequences)("%s", async (_what, tries, last) => {
  let status = 0;
  for (const t of tries) status = (await attempt(t)).status;
  expect(status).toBe(last);
});

test("thirty wrong passwords at once get ten tries", async () => {
  const sent = await Promise.all(wrong(30, () => "192.0.2.4").map(attempt));
  expect(sent.map((r) => r.status).sort()).toEqual([...Array(10).fill(401), ...Array(20).fill(429)]);
});

test("an unknown email and a wrong password give the same page", async () => {
  const page = async (email: string) => {
    const res = await attempt({ from: "192.0.2.5", email });
    return [res.status, (await res.text()).replaceAll(email, "")];
  };
  expect(await page("nobody@example.test")).toEqual(await page(p.owner.email));
});
