import { afterAll, beforeAll, expect, setDefaultTimeout, test } from "bun:test";
import { MB, checkUpload } from "../../src/rules/upload";
import { html } from "../../src/views/html";
import { startPortal, type Portal, type Req } from "../http/harness";
import { all, expectFilesToMatchRows, form, liveSite, snapshot, type Made } from "../http/helpers";
import { sized, uploadBodies, uploads } from "./corpus";

setDefaultTimeout(60_000);
let p: Portal;
let site: Made;
beforeAll(async () => {
  p = await startPortal();
  site = await liveSite(p);
});
afterAll(() => p?.stop());

const send = (req: Req) => p.admin(`/sites/${site.id}/versions`, { method: "POST", cookie: p.owner.cookie, ...req });

test.each(uploads)("%s", async (_what, name, bytes, result) => {
  const checked = checkUpload({ name, bytes }, { maxBytes: 5 * MB });
  expect(checked.ok ? "ok" : (checked.code as string)).toBe(result);

  const before = snapshot(p);
  const res = await send({ body: form({}, { name, body: bytes }) });
  if (result === "ok") {
    expect(res.status).toBe(303);
  } else {
    expect(res.status).toBe(422);
    expect(await res.text()).toContain(html`${checked.ok ? "" : checked.message}`.text);
    expect(snapshot(p)).toEqual(before);
  }
});

test.each(uploadBodies)("%s", async (_what, body, status, says) => {
  const before = snapshot(p);
  const res = await send({ body, headers: { "content-type": "multipart/form-data; boundary=B" } });
  expect(res.status).toBe(status);
  expect(await res.text()).toContain(says);
  expect(snapshot(p)).toEqual(before);
});

test("far over the limit with no Content-Length still gets the message", async () => {
  const chunk = new Uint8Array(MB).fill(97);
  let left = 20;
  const res = await send({
    headers: { "content-type": "multipart/form-data; boundary=B" },
    body: new ReadableStream<Uint8Array>({
      pull: (c) => (left-- > 0 ? c.enqueue(chunk) : c.close()),
    }),
  });
  expect(res.status).toBe(422);
  expect(await res.text()).toContain("larger than the limit of 5 MB");
});

test("a new limit applies to the next upload", async () => {
  const limit = (mb: string) => p.admin("/settings", { cookie: p.owner.cookie, body: new URLSearchParams({ max_upload_mb: mb }) });
  const upload = () => send({ body: form({}, { name: "a.html", body: sized(2 * MB) }) });
  expect((await upload()).status).toBe(303);
  await limit("1");
  expect((await upload()).status).toBe(422);
  await limit("2");
  expect((await upload()).status).toBe(303);
});

test("names are stored for show only, cut to 200 characters", () => {
  expect(all<{ n: number }>(p, "SELECT max(length(file_name)) AS n FROM versions")[0]!.n).toBe(200);
  expectFilesToMatchRows(p);
});
