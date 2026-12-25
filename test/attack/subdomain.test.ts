import { afterAll, beforeAll, expect, setDefaultTimeout, test } from "bun:test";
import { checkSubdomainName } from "../../src/rules/subdomain";
import { startPortal, type Portal } from "../http/harness";
import { createSite, form, html, one, snapshot } from "../http/helpers";
import { names } from "./corpus";

setDefaultTimeout(60_000);
let p: Portal;
beforeAll(async () => {
  p = await startPortal();
  await createSite(p, "already-there");
});
afterAll(() => p?.stop());

test.each(names)("the name %j", async (typed, result) => {
  if (typed.trim()) {
    const got = checkSubdomainName(typed, (n) => n === "already-there");
    expect(got.ok ? { stored: got.name } : { refused: got.code as string }).toEqual(result);
  }

  const title = `Title ${Bun.hash(typed)}`;
  const before = snapshot(p);
  const res = await p.admin("/sites", { cookie: p.owner.cookie, body: form({ title, name: typed }, { name: "a.html", body: html("x") }) });
  if ("refused" in result) {
    expect(res.status).toBe(422);
    expect(snapshot(p)).toEqual(before);
  } else {
    // The empty and the spaces-only name are suggested from the title.
    expect(res.status).toBe(303);
    const { name } = one<{ name: string }>(p, "SELECT name FROM sites WHERE title = ?", title);
    expect(name).toBe(result.stored || `title-${Bun.hash(typed)}`);
    // Free the name for the next input that means the same one.
    const { id } = one<{ id: number }>(p, "SELECT id FROM sites WHERE title = ?", title);
    await p.admin(`/sites/${id}/delete`, { method: "POST", cookie: p.owner.cookie });
  }
});
