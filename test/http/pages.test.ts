// What each page holds, for whom, through the real server.
import { afterAll, beforeAll, expect, setDefaultTimeout, spyOn, test } from "bun:test";
import { routes } from "../../src/admin/routes";
import { loadAssets } from "../../src/ui/assets";
import { startPortal, type Member, type Portal } from "./harness";
import { act, createSite, db, getPage, liveSite, one, snapshot } from "./helpers";

setDefaultTimeout(60_000);
let p: Portal;
let viewer: Member;
beforeAll(async () => {
  p = await startPortal();
  viewer = await p.addMember({ canPrepare: false, canPublish: false });
});
afterAll(() => p?.stop());

test("“Open site” is there for a live site only, and leads to its own address", async () => {
  const live = await liveSite(p, "open-live");
  const offline = await liveSite(p, "open-offline");
  await act(p, `/sites/${offline.id}/offline`);
  const never = await createSite(p, "open-never");
  const links = async (id: number) => [...(await getPage(p, `/sites/${id}`)).matchAll(/<a [^>]*>Open site<\/a>/g)].map((m) => m[0]);

  const [link, ...more] = await links(live.id);
  expect(more).toEqual([]);
  const origin = p.adminOrigin.replace("portal.", "open-live.");
  expect(link).toContain(`href="${origin}/"`);
  expect(link).toContain('rel="noopener noreferrer"');
  expect(await links(offline.id)).toEqual([]);
  expect(await links(never.id)).toEqual([]);
});

test("a page that cannot be drawn inside a change takes the change back", async () => {
  const site = await createSite(p, "undrawable");
  // A value the page cannot show: bytes where the file's name should be.
  db(p, (d) => d.query("UPDATE versions SET file_name = x'00' WHERE site_id = ?").run(site.id));
  const before = snapshot(p);
  const log = spyOn(console, "error").mockImplementation(() => {});
  try {
    // The preview link's page is drawn after its line in the activity log was written.
    const res = await act(p, `/sites/${site.id}/versions/${site.v1}/preview-link`);
    expect(res.status).toBe(500);
    expect(await res.text()).toContain("Something went wrong. Nothing was changed.");
    expect(log).toHaveBeenCalled();
  } finally {
    log.mockRestore();
  }
  expect(snapshot(p)).toEqual(before);
});

test("a site's page leads to the log of that site", async () => {
  const site = await liveSite(p, "logged-here");
  expect(await getPage(p, `/sites/${site.id}`)).toContain('<a href="/activity?q=logged-here">All activity</a>');
});

test("the upload limit reaches only the pages of people who may upload", async () => {
  const site = await liveSite(p, "limit-hidden");
  const data = async (who: { cookie: string }) => {
    const res = await p.admin(`/sites/${site.id}`, { cookie: who.cookie });
    return (JSON.parse(/id="page-data">([\s\S]*?)<\/script>/.exec(await res.text())![1]!) as { props: { maxBytes: number | null } }).props.maxBytes;
  };
  expect(await data(p.owner)).toBe(5 * 1048576);
  expect(await data(viewer)).toBeNull();
});

test("the account page says what the account may do", async () => {
  const says = async (who: { cookie: string }) => /<div class="beside-show">([\s\S]*?)<\/div>/.exec(await getPage(p, "/account", who))![1];
  expect(await says(p.owner)).toContain("<p>Owner, all permissions</p>");
  const both = await p.addMember({ canPrepare: true, canPublish: true });
  expect(await says(both)).toContain("<p>Prepare: upload and preview</p><p>Publish: preview, publish and restore</p>");
  expect(await says(viewer)).toContain("<p>You have no permission to prepare or publish. Ask the portal owner.</p>");
});

test("in production the script is asked for each time, so it is never older than its page", async () => {
  expect((await p.admin("/assets/app.js")).headers.get("cache-control")).toBe("no-cache");
});

test("in production the stylesheet is used at once and renewed beside it", async () => {
  expect((await p.admin("/assets/app.css")).headers.get("cache-control")).toBe("max-age=10, stale-while-revalidate=604800");
});

test("the server orders the board by name when the address says so", async () => {
  // Made so that the order of the last change is not also the order of the names.
  for (const name of ["order-b", "order-a", "order-c"]) await createSite(p, name);
  const rows = async (query: string) => [...(await getPage(p, `/${query}`)).matchAll(/class="plate-name">(order-[a-z])</g)].map((m) => m[1]);
  expect(await rows("?sort=name")).toEqual(["order-a", "order-b", "order-c"]);
  expect((await rows("")).join()).not.toBe("order-a,order-b,order-c");
});

test("the movement between pages is on only where the stylesheet is used at once", async () => {
  const css = async (development: boolean) => new TextDecoder().decode((await (await loadAssets(development))("app.css")).bytes);
  expect(await (await p.admin("/assets/app.css")).text()).toContain("@view-transition");
  expect(await css(false)).toContain("@view-transition { navigation: auto; }");
  expect(await css(true)).not.toContain("@view-transition");
});

type Tag = { name: string; attributes: string; text: string; inLabel: boolean };

/** The opening tags of a page in order, each with the text up to its closing tag. */
function tags(markup: string): Tag[] {
  let labels = 0;
  const found: Tag[] = [];
  for (const m of markup.matchAll(/<(\/?)([a-z0-9]+)([^>]*)>/g)) {
    const [all, closing, name, attributes] = m as unknown as [string, string, string, string];
    if (name === "label") labels += closing ? -1 : 1;
    if (closing) continue;
    const rest = markup.slice(m.index! + all.length);
    const end = rest.indexOf(`</${name}>`);
    found.push({ name, attributes, text: rest.slice(0, Math.max(end, 0)).replace(/<[^>]*>/g, "").trim(), inLabel: labels > 0 });
  }
  return found;
}

test("every page has one first heading, and every field and button a name", async () => {
  const site = await liveSite(p, "checked");
  const offline = await liveSite(p, "checked-offline");
  await act(p, `/sites/${offline.id}/offline`);
  const version = one<{ id: number }>(p, "SELECT id FROM versions WHERE site_id = ?", site.id).id;
  const id = String(site.id);
  const paths = routes
    .filter((r) => r.method === "GET" && !r.pattern.startsWith("/assets/"))
    .map((r) => r.pattern.replace(":id", id));
  const answers: [string, () => Promise<Response>][] = [
    ...paths.map((path): [string, () => Promise<Response>] => [path, () => p.admin(path, path === "/login" ? {} : { cookie: p.owner.cookie })]),
    ["offline site", () => p.admin(`/sites/${offline.id}`, { cookie: p.owner.cookie })],
    ["preview link", () => act(p, `/sites/${site.id}/versions/${version}/preview-link`)],
    ["not found", () => p.admin("/nope", { cookie: p.owner.cookie })],
    ["not allowed", () => p.admin("/team", { cookie: viewer.cookie })],
    ["wrong method", () => p.admin("/logout", { cookie: p.owner.cookie })],
    ["viewer's site", () => p.admin(`/sites/${site.id}`, { cookie: viewer.cookie })],
  ];
  expect(paths).toContain("/kit");
  for (const [what, ask] of answers) {
    const res = await ask();
    const page = tags((await res.text()).replace(/<script[\s\S]*?<\/script>/g, ""));
    const headings = page.filter((t) => t.name === "h1" || t.name === "h2").map((t) => t.name);
    expect([what, headings[0], headings.filter((h) => h === "h1").length]).toEqual([what, "h1", 1]);
    const labelled = page.filter((t) => t.name === "label").map((t) => / for="([^"]*)"/.exec(t.attributes)?.[1]);
    const nameless = page.filter((t) => {
      if (t.name === "button") return !t.text;
      if ((t.name !== "input" && t.name !== "select") || / type="hidden"/.test(t.attributes)) return false;
      const own = / id="([^"]*)"/.exec(t.attributes)?.[1];
      return !/ aria-label="[^"]+"/.test(t.attributes) && !t.inLabel && !(own && labelled.includes(own));
    });
    expect([what, nameless.map((t) => `<${t.name}${t.attributes}>`)]).toEqual([what, []]);
  }
});
