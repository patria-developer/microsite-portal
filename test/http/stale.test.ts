// The account that sends a form may be removed or demoted while the body is still arriving.
import { afterAll, beforeAll, describe, expect, setDefaultTimeout, spyOn, test } from "bun:test";
import * as database from "../../src/db";
import { startPortal, type Member, type Portal } from "./harness";
import { act, createSite, form, html, snapshot } from "./helpers";

setDefaultTimeout(60_000);
let p: Portal;
beforeAll(async () => {
  p = await startPortal();
});
afterAll(() => p?.stop());

/** Posts the form, holds the body open after the route's permission check, runs the change, then sends the rest. */
async function held(path: string, who: Member, body: FormData, meanwhile: () => Promise<void>) {
  const whole = new Response(body);
  const bytes = new Uint8Array(await whole.arrayBuffer());
  // Read from the body itself: the Response of a form names no content type in Bun.
  const boundary = new TextDecoder().decode(bytes.slice(2, bytes.indexOf(13)));
  const release = Promise.withResolvers<void>();
  const entered = Promise.withResolvers<void>();
  const real = database.maxUploadBytes;
  // The upload handlers ask for the limit just before they read the body.
  const spy = spyOn(database, "maxUploadBytes").mockImplementation((db) => {
    entered.resolve();
    return real(db);
  });
  try {
    const stream = new ReadableStream<Uint8Array>({
      async start(controller) {
        controller.enqueue(bytes.slice(0, 10));
        await release.promise;
        controller.enqueue(bytes.slice(10));
        controller.close();
      },
    });
    const sent = p.admin(path, { cookie: who.cookie, headers: { "content-type": `multipart/form-data; boundary=${boundary}` }, body: stream });
    await entered.promise;
    spy.mockRestore();
    await meanwhile();
    const before = snapshot(p);
    release.resolve();
    const res = await sent;
    expect(snapshot(p)).toEqual(before);
    return res;
  } finally {
    spy.mockRestore();
    release.resolve();
  }
}

const removed = async (m: Member) => {
  expect((await act(p, `/team/${m.id}/remove`)).status).toBe(303);
};
const demoted = async (m: Member) => {
  expect((await p.admin(`/team/${m.id}`, { cookie: p.owner.cookie, body: new URLSearchParams() })).status).toBe(303);
};

describe("removed or demoted during an upload body: nothing stored", () => {
  const file = { name: "a.html", body: html("late") };
  const uploads = {
    "create-site": async () => ({ path: "/sites", body: form({ title: "Late", name: "late" }, file) }),
    "upload-version": async () => ({ path: `/sites/${(await createSite(p)).id}/versions`, body: form({}, file) }),
  };
  test.each(Object.keys(uploads) as (keyof typeof uploads)[])("%s, removed", async (kind) => {
    const m = await p.addMember({ canPrepare: true, canPublish: false });
    const { path, body } = await uploads[kind]();
    const res = await held(path, m, body, () => removed(m));
    expect([res.status, res.headers.get("location")]).toEqual([303, "/login"]);
  });
  test.each(Object.keys(uploads) as (keyof typeof uploads)[])("%s, demoted", async (kind) => {
    const m = await p.addMember({ canPrepare: true, canPublish: false });
    const { path, body } = await uploads[kind]();
    const res = await held(path, m, body, () => demoted(m));
    expect(res.status).toBe(403);
    expect(await res.text()).toContain("You need the prepare permission to do this. Ask the portal owner.");
  });
});
