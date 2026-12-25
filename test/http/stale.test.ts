// The account that sends a form may be removed, demoted or signed out while the body is still arriving.
import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from "bun:test";
import { routes, type Route } from "../../src/admin/routes";
import { startPortal, type Member, type Portal } from "./harness";
import { act, createSite, db, form, freshName, html, snapshot } from "./helpers";

setDefaultTimeout(60_000);
let p: Portal;
beforeAll(async () => {
  p = await startPortal();
});
afterAll(() => p?.stop());

/**
 * Posts the form and holds its body open. Once the router has let the request through to the
 * handler, runs the change, sends the rest, and expects the handler to have stored nothing.
 */
async function held(route: Route, path: string, cookie: string, body: FormData, meanwhile: (sessionHash: string) => unknown) {
  const whole = new Response(body);
  const bytes = new Uint8Array(await whole.arrayBuffer());
  // Read from the body itself: the Response of a form names no content type in Bun.
  const boundary = new TextDecoder().decode(bytes.slice(2, bytes.indexOf(13)));
  const release = Promise.withResolvers<void>();
  let before: ReturnType<typeof snapshot> | undefined;
  const real = route.handler;
  route.handler = async (ctx) => {
    route.handler = real;
    await meanwhile(ctx.sessionHash!);
    before = snapshot(p);
    release.resolve();
    return real(ctx);
  };
  try {
    const stream = new ReadableStream<Uint8Array>({
      async start(controller) {
        controller.enqueue(bytes.slice(0, 10));
        await release.promise;
        controller.enqueue(bytes.slice(10));
        controller.close();
      },
    });
    const res = await p.admin(path, { cookie, headers: { "content-type": `multipart/form-data; boundary=${boundary}` }, body: stream });
    expect(before).toBeDefined();
    expect(snapshot(p)).toEqual(before!);
    return res;
  } finally {
    route.handler = real;
    release.resolve();
  }
}

const file = { name: "a.html", body: html("late") };

const removed = async (m: Member) => {
  expect((await act(p, `/team/${m.id}/remove`)).status).toBe(303);
};
const demoted = async (m: Member) => {
  expect((await p.admin(`/team/${m.id}`, { cookie: p.owner.cookie, body: new URLSearchParams() })).status).toBe(303);
};

describe("removed or demoted during an upload body: nothing stored", () => {
  const uploads = {
    "create-site": async () => ({ pattern: "/sites", path: "/sites", body: form({ title: "Late", name: "late" }, file) }),
    "upload-version": async () => ({ pattern: "/sites/:id/versions", path: `/sites/${(await createSite(p)).id}/versions`, body: form({}, file) }),
  };
  const send = async (kind: keyof typeof uploads, m: Member, meanwhile: (m: Member) => Promise<void>) => {
    const { pattern, path, body } = await uploads[kind]();
    const route = routes.find((r) => r.method === "POST" && r.pattern === pattern)!;
    return held(route, path, m.cookie, body, () => meanwhile(m));
  };
  test.each(Object.keys(uploads) as (keyof typeof uploads)[])("%s, removed", async (kind) => {
    const m = await p.addMember({ canPrepare: true, canPublish: false });
    const res = await send(kind, m, removed);
    expect([res.status, res.headers.get("location")]).toEqual([303, "/login"]);
  });
  test.each(Object.keys(uploads) as (keyof typeof uploads)[])("%s, demoted", async (kind) => {
    const m = await p.addMember({ canPrepare: true, canPublish: false });
    const res = await send(kind, m, demoted);
    expect(res.status).toBe(403);
    expect(await res.text()).toContain("You need the prepare permission to do this. Ask the portal owner.");
  });
});

// From the route table, so that a new form is covered without anyone adding it here.
describe("session ended while the body arrives: nothing stored", () => {
  const changes = routes.filter((r) => r.method === "POST" && r.action !== "public");
  test.each(changes.map((r) => [r.pattern, r] as const))("POST %s", async (pattern, route) => {
    const site = await createSite(p);
    const member = await p.addMember({ canPrepare: false, canPublish: false });
    const path = pattern.replace(":id", String(site.id)).replace(":vid", String(site.v1)).replace(":uid", String(member.id));
    // Every field of every form, each with a value its handler accepts, so that only the session stands in the way.
    const body = form(
      {
        title: "Late",
        name: freshName("late"),
        email: `${freshName("late")}@example.test`,
        password: "0123456789",
        can_prepare: "1",
        max_upload_mb: "6",
        current_password: p.owner.password,
        new_password: p.owner.password,
      },
      file,
    );
    // A session of its own: it is about to be ended.
    const cookie = await p.signIn(p.owner.email, p.owner.password);
    const res = await held(route, path, cookie, body, (sessionHash) => {
      expect(db(p, (d) => d.query("DELETE FROM sessions WHERE token_hash = ?").run(sessionHash)).changes).toBe(1);
    });
    expect([res.status, res.headers.get("location")]).toEqual([303, "/login"]);
  });
});
