// The attack inputs, one array per family. Each test/attack file runs its whole array.
import { MB } from "../../src/rules/upload";

const BASE = "example.test";

/** Host headers as sent, and what the install domain example.test must make of each. */
export const hosts: [host: string, kind: "admin" | "site" | "unknown"][] = [
  [`PORTAL.EXAMPLE.TEST`, "admin"],
  [`portal.${BASE}:443`, "admin"],
  [`portal.${BASE}:65535`, "admin"],
  [`portal.${BASE}.`, "admin"],
  [`Shop.${BASE}:8080`, "site"],
  [`portal.${BASE}:99999`, "unknown"],
  [`portal.${BASE}..`, "unknown"],
  ["", "unknown"],
  ["evil.example", "unknown"],
  [BASE, "unknown"],
  [`a.b.${BASE}`, "unknown"],
  [`portal.${BASE}.evil.example`, "unknown"],
  [`x${BASE}`, "unknown"],
  [`evil.example.${BASE}`, "unknown"],
  [`xn--a.${BASE}`, "unknown"],
  [`${"h".repeat(300)}.${BASE}`, "unknown"],
  [`a_b.${BASE}`, "unknown"],
  [`a%2eb.${BASE}`, "unknown"],
  [`a b.${BASE}`, "unknown"],
  [`a@portal.${BASE}`, "unknown"],
  [`portal.${BASE}/x`, "unknown"],
  [`portal.${BASE}\r\nHost: portal.${BASE}`, "unknown"],
  ["192.0.2.1", "unknown"],
];

/** What is typed as an address name: the refusal, or the name that is stored ("" = suggested from the title). */
export const names: [typed: string, result: { stored: string } | { refused: string }][] = [
  ["", { stored: "" }],
  ["   ", { stored: "" }],
  ["UPPER-Case", { stored: "upper-case" }],
  ["a".repeat(63), { stored: "a".repeat(63) }],
  ["a".repeat(64), { refused: "too-long" }],
  ["in ner", { refused: "bad-characters" }],
  ["a_b", { refused: "bad-characters" }],
  ["a.b", { refused: "bad-characters" }],
  ["a/b", { refused: "bad-characters" }],
  ["..", { refused: "bad-characters" }],
  ["-lead", { refused: "edge-hyphen" }],
  ["trail-", { refused: "edge-hyphen" }],
  ["naïve", { refused: "bad-characters" }],
  ["party\u{1F389}", { refused: "bad-characters" }],
  ["x';--", { refused: "bad-characters" }],
  ['"quoted"', { refused: "bad-characters" }],
  ["nul\0l", { refused: "bad-characters" }],
  ["xn--abc", { refused: "punycode" }],
  ["www", { refused: "reserved" }],
  ["Admin", { refused: "reserved" }],
  ["MAIL", { refused: "reserved" }],
  ["aPi", { refused: "reserved" }],
  ["Portal", { refused: "reserved" }],
  ["already-there", { refused: "taken" }],
  ["ALREADY-THERE", { refused: "taken" }],
];

const enc = (s: string) => new TextEncoder().encode(s);
const join = (...parts: (string | number[])[]) =>
  new Uint8Array(Buffer.concat(parts.map((p) => (typeof p === "string" ? enc(p) : new Uint8Array(p)))));
/** An accepted page of exactly n bytes. */
export const sized = (n: number) => {
  const b = new Uint8Array(n).fill(97);
  b.set(enc("<html>"));
  return b;
};
const PAGE = "<!doctype html><p>ok</p>";

/** Uploaded files, under the default limit of 5 MB. */
export const uploads: [what: string, name: string, bytes: Uint8Array, result: "ok" | string][] = [
  ["0 bytes", "a.html", new Uint8Array(), "empty"],
  ["exactly the limit", "a.html", sized(5 * MB), "ok"],
  ["the limit plus 1", "a.html", sized(5 * MB + 1), "too-large"],
  ["far over the limit", "a.html", sized(20 * MB), "too-large"],
  [".HTML", "A.HTML", enc(PAGE), "ok"],
  [".htm", "a.htm", enc(PAGE), "ok"],
  ["no extension", "page", enc(PAGE), "not-html-name"],
  ["page.html.exe", "page.html.exe", enc(PAGE), "not-html-name"],
  ["page.exe.html with binary content", "page.exe.html", join([0x4d, 0x5a, 0x90, 0, 3, 0]), "binary"],
  ["a ZIP renamed", "a.html", join([0x50, 0x4b, 3, 4, 0x14, 0, 0, 0]), "binary"],
  ["UTF-16 with a byte order mark", "a.html", join([0xff, 0xfe], [...Buffer.from(PAGE, "utf16le")]), "not-utf8"],
  ["one invalid byte in the middle", "a.html", join("<html>", [0x80], "</html>"), "not-utf8"],
  ["a NUL byte", "a.html", join("<html>", [0], "</html>"), "binary"],
  ["a UTF-8 byte order mark and a doctype", "a.html", join([0xef, 0xbb, 0xbf], PAGE), "ok"],
  ["plain text", "a.html", enc("just words"), "not-html"],
  ["<HTML> in upper case", "a.html", enc("<HTML></HTML>"), "ok"],
  ["a name with ../../", "../../up.html", enc(PAGE), "ok"],
  ["a name with <script>", "<script>x</script>.html", enc(PAGE), "ok"],
  ["a name of 500 characters", `${"n".repeat(495)}.html`, enc(PAGE), "ok"],
];

const part = (disposition: string, content: string) => `--B\r\nContent-Disposition: form-data; ${disposition}\r\n\r\n${content}\r\n`;
/** Upload bodies written by hand: the multipart text, and the status and words that answer it. */
export const uploadBodies: [what: string, body: string, status: number, says: string][] = [
  ["no file field", `${part('name="other"', "x")}--B--\r\n`, 422, "Choose an HTML file to upload."],
  ["a file input left empty", `${part('name="file"; filename=""', "")}--B--\r\n`, 422, "Choose an HTML file to upload."],
  ["a text field named file", `${part('name="file"', "<html>")}--B--\r\n`, 422, "Choose an HTML file to upload."],
  ["not a form", "nothing like a form", 400, "The portal could not read this form."],
  [
    "two file fields, the first counts",
    `${part('name="file"; filename="a.txt"', "<html>")}${part('name="file"; filename="b.html"', "<html>")}--B--\r\n`,
    422,
    "“a.txt” is not an .html file.",
  ],
];

/** Changes to a valid token `<id>.<expires>.<signature>`; none of the results may open anything. */
export const tokenChanges: [what: string, change: (id: string, expires: string, signature: string) => string][] = [
  ["a later end", (i, e, s) => `${i}.${Number(e) + 1}.${s}`],
  ["another version", (i, e, s) => `${Number(i) + 1}.${e}.${s}`],
  ["a short signature", (i, e, s) => `${i}.${e}.${s.slice(1)}`],
  ["a long signature", (i, e, s) => `${i}.${e}.${s}A`],
  ["empty", () => ""],
  ["no dot", (i, e, s) => `${i}${e}${s}`],
  ["extra dots", (i, e, s) => `${i}..${e}.${s}`],
  ["a trailing dot", (i, e, s) => `${i}.${e}.${s}.`],
  ["non-base64 characters", (i, e, s) => `${i}.${e}.${s.slice(0, -2)}!*`],
  ["percent-encoded", (i, e, s) => `${i}%2E${e}.${s}`],
  ["a slash after it", (i, e, s) => `${i}.${e}.${s}/`],
  ["..", () => ".."],
  ["%2e%2e", () => "%2e%2e"],
  ["a path out of the folder", (i, e, s) => `../__preview/x/${i}.${e}.${s}`],
];

/** Origin headers that are not the admin origin https://portal.example.test. */
export const origins: (string | null)[] = [
  null,
  "null",
  "",
  `https://shop.${BASE}`,
  `https://${BASE}`,
  `http://portal.${BASE}`,
  `https://portal.${BASE}:4443`,
  `https://portal.${BASE}:443`,
  `https://portal.${BASE}/`,
  `https://PORTAL.${BASE}`,
];

/** Ids in a path that name nothing. */
export const badIds = ["0", "-1", "1.5", "abc", "1e3", "01", "9".repeat(30), "0x1", "%31", "1%00"];

/** Request targets on a site address, as raw bytes, with the status each gets on a live site. */
export const sitePaths: [method: string, path: string, status: number][] = [
  ...["/../portal.db", "/%2e%2e/portal.db", "/..%2f..%2fportal.db", "/a\\..\\portal.db", "//", "/index.html/", "/%00", "/%zz", `/${"p".repeat(5000)}`].map(
    (path): [string, string, number] => ["GET", path, 404],
  ),
  ["GET", "/?utm_source=x", 200],
  ["POST", "/", 405],
  ["DELETE", "/", 405],
  ["OPTIONS", "/", 405],
];
