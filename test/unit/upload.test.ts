import { expect, test } from "bun:test";
import { HARD_MAX_UPLOAD_BYTES, MB, checkUpload, formatBytes, tooLargeMessage } from "../../src/rules/upload";

const bytes = (s: string) => new TextEncoder().encode(s);
const big = new Uint8Array(MB + 1).fill(97);

test.each([
  [null, "Choose an HTML file to upload."],
  [{ name: "a.txt", bytes: bytes("x") }, "Upload one .html file. “a.txt” is not an .html file."],
  [{ name: "a.html", bytes: bytes("") }, "This file is empty. Export the page again and upload it."],
  [
    { name: "a.html", bytes: big },
    "This file is larger than the limit of 1 MB. Make it smaller, for example by linking large images from a public URL, or ask the portal owner to raise the limit in Settings.",
  ],
  [{ name: "a.html", bytes: new Uint8Array([0xe9]) }, "This file is not saved as UTF-8 text. Save it as UTF-8 and upload it again."],
  [{ name: "a.html", bytes: new Uint8Array([0]) }, "This does not look like an HTML file. Upload the .html file your tool exported."],
  [{ name: "a.html", bytes: bytes("hello") }, "This file has no <html> element or <!doctype html> line. Upload a complete HTML page."],
])("the wording for %#", (file, message) => {
  const got = checkUpload(file, { maxBytes: MB });
  expect(got.ok ? "accepted" : got.message).toBe(message);
});

test("sizes under a whole MB stay readable", () => {
  expect([formatBytes(12), formatBytes(2048), formatBytes(1.5 * MB)]).toEqual(["12 bytes", "2 KB", "1.5 MB"]);
});

test("at the highest limit the message does not say to have it raised", () => {
  expect(tooLargeMessage(HARD_MAX_UPLOAD_BYTES)).toBe(
    "This file is larger than the limit of 50 MB. Make it smaller, for example by linking large images from a public URL.",
  );
  expect(tooLargeMessage(HARD_MAX_UPLOAD_BYTES - MB)).toEndWith("or ask the portal owner to raise the limit in Settings.");
});
