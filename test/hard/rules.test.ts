// Hard cases for the pure rules. Written from the build brief before the code.
import { describe, expect, test } from "bun:test";
import { checkEmail, checkPassword } from "../../src/rules/account";
import { classifyHost } from "../../src/rules/hosts";
import { can, refusalMessage, type Action, type Actor } from "../../src/rules/permissions";
import { PREVIEW_LINK_HOURS, readPreviewToken, signPreviewToken } from "../../src/rules/previewLink";
import { siteState, versionState } from "../../src/rules/state";
import { RESERVED_NAMES, checkSubdomainName, suggestSubdomainName } from "../../src/rules/subdomain";
import {
  DEFAULT_MAX_UPLOAD_BYTES,
  HARD_MAX_UPLOAD_BYTES,
  checkUpload,
  formatBytes,
  parseLimitMb,
  tooLargeMessage,
} from "../../src/rules/upload";

const MB = 1_048_576;
const utf8 = (s: string) => new TextEncoder().encode(s);
const none = () => false;

/** A repeatable random number source, so a failure can be run again. */
function seeded(seed: number): () => number {
  let s = seed;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

describe("classifyHost", () => {
  const BASE = "example.test";
  const label63 = "a".repeat(63);

  const admin = [
    "portal.example.test",
    "PORTAL.Example.TEST",
    "portal.example.test:443",
    "portal.example.test:4443",
    "portal.example.test.",
    "portal.example.test.:443",
  ];
  test.each(admin)("%s is the admin host", (host) => {
    expect(classifyHost(host, BASE)).toEqual({ kind: "admin" });
  });

  const sites: [string, string][] = [
    ["festival.example.test", "festival"],
    ["Festival.Example.Test:8443", "festival"],
    ["festival.example.test.", "festival"],
    ["www.example.test", "www"],
    [`${label63}.example.test`, label63],
  ];
  test.each(sites)("%s is a site host", (host, name) => {
    expect(classifyHost(host, BASE)).toEqual({ kind: "site", name });
  });

  const unknown: (string | null)[] = [
    null,
    "",
    " ",
    ".",
    ":443",
    "example.test",
    "example.test:443",
    ".example.test",
    "a.b.example.test",
    "a.portal.example.test",
    "evil.example",
    "evil.example.example.test",
    "portal.example.test.evil.example",
    "xexample.test",
    "portalexample.test",
    "portal.example.test..",
    "a_b.example.test",
    "a b.example.test",
    " a.example.test",
    "a%2e.example.test",
    "xn--.example.test",
    "xn--abc.example.test",
    "x@portal.example.test",
    "portal.example.test/login",
    "a.example.test, portal.example.test",
    "portal.example.test:99999",
    "portal.example.test:443:1",
    "portal.example.test:-1",
    "portal.example.test:4a",
    "é.example.test",
    "a.example.test\0",
    "a.example.test\n",
    "127.0.0.1:4400",
    "[::1]:4400",
    "app:4400",
    `${"a".repeat(64)}.example.test`,
    `${"a".repeat(300)}.example.test`,
  ];
  test.each(unknown.map((h) => [JSON.stringify(h), h] as const))("%s is unknown", (_shown, host) => {
    expect(classifyHost(host, BASE)).toEqual({ kind: "unknown" });
  });

  test("the dots of the install domain are not wildcards", () => {
    expect(classifyHost("portal.exampleXtest", BASE)).toEqual({ kind: "unknown" });
    expect(classifyHost("a.exampleXtest", BASE)).toEqual({ kind: "unknown" });
  });

  test("a one-label install domain works for local use", () => {
    expect(classifyHost("portal.localhost:4400", "localhost")).toEqual({ kind: "admin" });
    expect(classifyHost("festival.localhost:4400", "localhost")).toEqual({ kind: "site", name: "festival" });
    expect(classifyHost("localhost:4400", "localhost")).toEqual({ kind: "unknown" });
  });

  test("every accepted Host can be parsed as a URL and names the same host", () => {
    const rnd = seeded(7);
    const parts = ["portal", "a", "x-1", ".", ".", "..", ":", "443", "99999", "example.test", ".example.test",
      "example", "test", "_", "%2e", "@", "/", ",", " ", "é", "xn--", "A"];
    let accepted = 0;
    for (let i = 0; i < 30_000; i++) {
      let host = "";
      const n = 1 + Math.floor(rnd() * 5);
      for (let k = 0; k < n; k++) host += parts[Math.floor(rnd() * parts.length)]!;
      const got = classifyHost(host, BASE);
      if (got.kind === "unknown") continue;
      accepted++;
      const url = URL.parse(`http://${host}/p`);
      const want = got.kind === "admin" ? "portal.example.test" : `${got.name}.example.test`;
      expect([host, url?.hostname.replace(/\.$/, ""), url?.pathname]).toEqual([host, want, "/p"]);
    }
    expect(accepted).toBeGreaterThan(100);
  });
});

describe("checkSubdomainName", () => {
  const good: [string, string][] = [
    ["festival", "festival"],
    ["  Festival-2 ", "festival-2"],
    ["a", "a"],
    ["1", "1"],
    ["a--b", "a--b"],
    ["wwww", "wwww"],
    ["portal-2", "portal-2"],
    ["a".repeat(63), "a".repeat(63)],
  ];
  test.each(good)("%p is accepted", (input, name) => {
    expect(checkSubdomainName(input, none)).toEqual({ ok: true, name });
  });

  const bad: [string, string][] = [
    ["", "bad-characters"],
    ["   ", "bad-characters"],
    ["my site", "bad-characters"],
    ["my_site", "bad-characters"],
    ["a.b", "bad-characters"],
    ["a/b", "bad-characters"],
    ["..", "bad-characters"],
    ["café", "bad-characters"],
    ["fête".normalize("NFD"), "bad-characters"],
    ["\u{1F389}", "bad-characters"],
    ["a\0", "bad-characters"],
    ["a\nb", "bad-characters"],
    ["x';--", "bad-characters"],
    ["<b>", "bad-characters"],
    ["a".repeat(64), "too-long"],
    ["-".repeat(64), "too-long"],
    ["-", "edge-hyphen"],
    ["-a", "edge-hyphen"],
    ["a-", "edge-hyphen"],
    ["xn--abc", "punycode"],
    ["XN--abc", "punycode"],
    ["xn--a-", "edge-hyphen"],
  ];
  test.each(bad)("%p is refused as %s", (input, code) => {
    const got = checkSubdomainName(input, none);
    expect(got.ok ? "accepted" : got.code).toBe(code as never);
  });

  test("the reserved names are exactly the ones in the spec, in any case", () => {
    expect([...RESERVED_NAMES].sort()).toEqual(["admin", "api", "mail", "portal", "www"]);
    for (const name of RESERVED_NAMES) {
      for (const input of [name, name.toUpperCase(), ` ${name} `]) {
        const got = checkSubdomainName(input, none);
        expect([input, got.ok ? "accepted" : got.code]).toEqual([input, "reserved"]);
      }
    }
  });

  test("a taken name is asked for in its stored form, and the message offers a free one", () => {
    const asked: string[] = [];
    const isTaken = (n: string) => {
      asked.push(n);
      return n === "festival" || n === "festival-2";
    };
    const got = checkSubdomainName(" FESTIVAL ", isTaken);
    expect(got).toEqual({
      ok: false,
      code: "taken" as never,
      message: "“festival” is already used by another site. “festival-3” is free.",
    });
    expect(asked.every((n) => n === n.trim().toLowerCase())).toBe(true);
  });

  test("the messages say what to do", () => {
    const message = (input: string) => {
      const got = checkSubdomainName(input, none);
      return got.ok ? "accepted" : got.message;
    };
    expect(message("my site")).toBe("Use only lowercase letters, digits and hyphens.");
    expect(message("a".repeat(70))).toBe("The name can have at most 63 characters. This one has 70.");
    expect(message("-a")).toBe("The name cannot start or end with a hyphen.");
    expect(message("xn--abc")).toBe("The name cannot start with “xn--”.");
    expect(message("www")).toBe("“www” is reserved. “www-2” is free.");
  });
});

describe("suggestSubdomainName", () => {
  const cases: [string, string][] = [
    ["Campus Festival", "campus-festival"],
    ["  Café -- Été!  ", "cafe-ete"],
    ["\u{1F389}\u{1F389}", "site"],
    ["", "site"],
    ["---", "site"],
    ["Portal", "portal-2"],
    ["xn--abc", "xn-abc"],
  ];
  test.each(cases)("%p gives %s", (title, name) => {
    expect(suggestSubdomainName(title, none)).toBe(name);
  });

  test("whatever the title and the names in use, the suggestion passes the check", () => {
    const rnd = seeded(11);
    const alphabet = ["a", "B", "z", "9", "-", "-", " ", ".", "_", "é", "ß", "İ", "\u{1F389}", "字", "x", "n", "\0", "<", "'"];
    const seeds = ["www", "admin", "xn--", "a".repeat(62), "a".repeat(63), `${"a".repeat(61)}-b`, `${"a".repeat(60)}---bb`, ""];
    for (let i = 0; i < 3_000; i++) {
      let title = seeds[Math.floor(rnd() * seeds.length)]!;
      const n = Math.floor(rnd() * 12);
      for (let k = 0; k < n; k++) title += alphabet[Math.floor(rnd() * alphabet.length)]!;
      const taken = new Set<string>();
      for (let k = 0; k < 12; k++) {
        const name = suggestSubdomainName(title, (x) => taken.has(x));
        expect([title, checkSubdomainName(name, (x) => taken.has(x))]).toEqual([title, { ok: true, name }]);
        taken.add(name);
      }
    }
  });
});

describe("checkUpload", () => {
  const limits = { maxBytes: 5 * MB };
  const page = "<!doctype html><title>x</title>";
  const code = (file: { name: string; bytes: Uint8Array } | null, l = limits) => {
    const got = checkUpload(file, l);
    return got.ok ? "ok" : got.code;
  };
  const bytes = (...b: number[]) => new Uint8Array(b);
  const join = (...parts: Uint8Array[]) => new Uint8Array(Buffer.concat(parts));
  const utf16le = (s: string) => new Uint8Array(Buffer.from(s, "utf16le"));

  const table: [string, { name: string; bytes: Uint8Array } | null, string][] = [
    ["no file", null, "missing"],
    ["a file input left empty", { name: "", bytes: bytes() }, "missing"],
    ["a normal page", { name: "index.html", bytes: utf8(page) }, "ok"],
    ["upper-case ending", { name: "INDEX.HTML", bytes: utf8(page) }, "ok"],
    ["the short ending", { name: "a.htm", bytes: utf8(page) }, "ok"],
    ["a path in the name", { name: "../../a.html", bytes: utf8(page) }, "ok"],
    ["no ending", { name: "index", bytes: utf8(page) }, "not-html-name"],
    ["a second ending", { name: "page.html.exe", bytes: utf8(page) }, "not-html-name"],
    ["the ending without its dot", { name: "pagehtml", bytes: utf8(page) }, "not-html-name"],
    ["xhtml", { name: "page.xhtml", bytes: utf8(page) }, "not-html-name"],
    ["an empty .txt reports the name first", { name: "a.txt", bytes: bytes() }, "not-html-name"],
    ["an empty page", { name: "a.html", bytes: bytes() }, "empty"],
    ["<HTML> in upper case", { name: "a.html", bytes: utf8("<HTML><BODY>x") }, "ok"],
    ["a UTF-8 byte order mark", { name: "a.html", bytes: join(bytes(0xef, 0xbb, 0xbf), utf8(page)) }, "ok"],
    ["UTF-16, little end first", { name: "a.html", bytes: join(bytes(0xff, 0xfe), utf16le(page)) }, "not-utf8"],
    ["UTF-16, big end first", { name: "a.html", bytes: join(bytes(0xfe, 0xff), utf16le(page).reverse()) }, "not-utf8"],
    ["one Windows-1252 letter", { name: "a.html", bytes: join(utf8(page), bytes(0xe9), utf8("t")) }, "not-utf8"],
    ["a cut-off last letter", { name: "a.html", bytes: join(utf8(page), bytes(0xc3)) }, "not-utf8"],
    ["a NUL byte", { name: "a.html", bytes: join(utf8(page), bytes(0), utf8("x")) }, "binary"],
    ["a renamed ZIP", { name: "a.html", bytes: join(bytes(0x50, 0x4b, 3, 4, 0x14, 0, 0, 0, 8, 0, 0xe9), utf8(page)) }, "binary"],
    ["a renamed PNG", { name: "a.html", bytes: bytes(0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10, 0, 0, 0, 13) }, "binary"],
    ["plain text", { name: "a.html", bytes: utf8("Hello") }, "not-html"],
    ["escaped markup", { name: "a.html", bytes: utf8("&lt;html&gt;") }, "not-html"],
  ];
  test.each(table)("%s", (_what, file, want) => {
    expect(code(file)).toBe(want as never);
  });

  test("the limit itself passes, one byte more does not, and the message states the limit once", () => {
    const filled = (n: number) => {
      const b = new Uint8Array(n).fill(97);
      b.set(utf8("<html>"));
      return { name: "a.html", bytes: b };
    };
    expect(code(filled(5 * MB))).toBe("ok");
    const over = checkUpload(filled(5 * MB + 1), limits);
    expect(over).toEqual({ ok: false, code: "too-large" as never, message: tooLargeMessage(5 * MB) });
    expect(tooLargeMessage(5 * MB).split("5 MB")).toHaveLength(2);
    expect(code(filled(MB + 1), { maxBytes: MB })).toBe("too-large" as never);
  });

  test("the refused name is in the message as typed; escaping is the page's work", () => {
    const got = checkUpload({ name: "<b>.pdf", bytes: utf8("x") }, limits);
    expect(got.ok ? "" : got.message).toBe("Upload one .html file. “<b>.pdf” is not an .html file.");
  });

  test("sizes and limits", () => {
    expect(DEFAULT_MAX_UPLOAD_BYTES).toBe(5 * MB);
    expect(HARD_MAX_UPLOAD_BYTES).toBe(50 * MB);
    expect(formatBytes(5 * MB)).toBe("5 MB");
    expect(formatBytes(50 * MB)).toBe("50 MB");
  });
});

describe("parseLimitMb", () => {
  test.each([["1", 1], ["50", 50], [" 7 ", 7]] as [string, number][])("%p is accepted", (input, mb) => {
    expect(parseLimitMb(input)).toEqual({ ok: true, bytes: mb * MB });
  });
  test.each(["", " ", "0", "00", "51", "100", "-1", "+5", "1.5", "5.0", "1e1", "0x5", "5MB", "5 0", "٥", "NaN", "Infinity"])(
    "%p is refused",
    (input) => {
      expect(parseLimitMb(input)).toEqual({ ok: false, message: "The limit must be a whole number from 1 to 50 MB." });
    },
  );
});

describe("preview tokens", () => {
  const secret = new Uint8Array(32).fill(7);
  const now = 1_800_000_000;
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
  const token = signPreviewToken(secret, { versionId: 42, expiresAt: now + 60 });

  test("a fresh token gives its version, until the second it expires", () => {
    expect(readPreviewToken(secret, token, now)).toBe(42);
    expect(readPreviewToken(secret, token, now + 59)).toBe(42);
    expect(readPreviewToken(secret, token, now + 60)).toBeNull();
    expect(readPreviewToken(secret, token, now + 61)).toBeNull();
    expect(PREVIEW_LINK_HOURS).toBe(24);
  });

  test("a token is safe in a path as it is", () => {
    expect(token).toMatch(/^[A-Za-z0-9._-]+$/);
  });

  test("changing any one character to any other makes it invalid", () => {
    const survivors: string[] = [];
    for (let i = 0; i < token.length; i++) {
      for (const c of `${alphabet}.`) {
        if (c === token[i]) continue;
        const changed = token.slice(0, i) + c + token.slice(i + 1);
        if (readPreviewToken(secret, changed, now) !== null) survivors.push(changed);
      }
    }
    expect(survivors).toEqual([]);
  });

  const [id, exp, sig] = token.split(".") as [string, string, string];
  const broken: [string, string][] = [
    ["empty", ""],
    ["no dot", "abc"],
    ["only dots", ".."],
    ["no signature", `${id}.${exp}.`],
    ["signature left out", `${id}.${exp}`],
    ["an extra part", `${token}.x`],
    ["a dot at the end", `${token}.`],
    ["cut short", token.slice(0, -1)],
    ["one character more", `${token}A`],
    ["padding added", `${token}=`],
    ["a line break added", `${token}\n`],
    ["a space in front", ` ${token}`],
    ["a leading zero", `0${id}.${exp}.${sig}`],
    ["a plus sign", `+${id}.${exp}.${sig}`],
    ["another version", `43.${exp}.${sig}`],
    ["a later end", `${id}.${Number(exp) + 9999}.${sig}`],
    ["an end that is not a number", `${id}.NaN.${sig}`],
    ["letters outside the alphabet", `${id}.${exp}.${"é".repeat(43)}`],
    ["very long", "a".repeat(100_000)],
  ];
  test.each(broken)("%s", (_what, bad) => {
    expect(readPreviewToken(secret, bad, now)).toBeNull();
  });

  test("another key makes another signature", () => {
    const other = new Uint8Array(32).fill(8);
    expect(readPreviewToken(other, token, now)).toBeNull();
    expect(readPreviewToken(secret, signPreviewToken(other, { versionId: 42, expiresAt: now + 60 }), now)).toBeNull();
  });
});

describe("permissions", () => {
  const actors: Record<string, Actor> = {
    anonymous: null,
    none: { role: "member", canPrepare: false, canPublish: false },
    prepare: { role: "member", canPrepare: true, canPublish: false },
    publish: { role: "member", canPrepare: false, canPublish: true },
    both: { role: "member", canPrepare: true, canPublish: true },
    owner: { role: "owner", canPrepare: false, canPublish: false },
  };
  const matrix: Record<Action, string[]> = {
    "site.view": ["none", "prepare", "publish", "both", "owner"],
    "activity.view": ["none", "prepare", "publish", "both", "owner"],
    "account.password": ["none", "prepare", "publish", "both", "owner"],
    "site.create": ["prepare", "both", "owner"],
    "version.upload": ["prepare", "both", "owner"],
    "preview.create": ["prepare", "publish", "both", "owner"],
    "version.publish": ["publish", "both", "owner"],
    "site.offline": ["owner"],
    "site.delete": ["owner"],
    "team.manage": ["owner"],
    "settings.manage": ["owner"],
  };
  const rows = Object.entries(matrix).flatMap(([action, allowed]) =>
    Object.keys(actors).map((who) => [who, action as Action, allowed.includes(who)] as const),
  );
  test.each(rows)("%s, %s: %p", (who, action, allowed) => {
    expect(can(actors[who]!, action)).toBe(allowed);
  });

  test("an unknown role or action is refused", () => {
    for (const role of ["admin", "Owner", "", "constructor"]) {
      const actor = { role, canPrepare: true, canPublish: true } as unknown as Actor;
      for (const action of Object.keys(matrix) as Action[]) expect([role, action, can(actor, action)]).toEqual([role, action, false]);
    }
    for (const action of ["", "site.destroy", "toString", "__proto__"]) {
      expect([action, can(actors.owner!, action as Action)]).toEqual([action, false]);
    }
  });

  test("the refusal names what is missing", () => {
    const ask = "to do this. Ask the portal owner.";
    expect(refusalMessage("version.upload")).toBe(`You need the prepare permission ${ask}`);
    expect(refusalMessage("site.create")).toBe(`You need the prepare permission ${ask}`);
    expect(refusalMessage("version.publish")).toBe(`You need the publish permission ${ask}`);
    expect(refusalMessage("preview.create")).toBe(`You need the prepare or the publish permission ${ask}`);
    for (const a of ["site.offline", "site.delete", "team.manage", "settings.manage"] as Action[]) {
      expect(refusalMessage(a)).toBe("Only the portal owner can do this.");
    }
  });
});

describe("states", () => {
  test("offline wins over everything, then unpublished", () => {
    expect(siteState({ status: "offline", publishedVersionId: 3 })).toBe("offline");
    expect(siteState({ status: "offline", publishedVersionId: null })).toBe("offline");
    expect(siteState({ status: "online", publishedVersionId: null })).toBe("unpublished");
    expect(siteState({ status: "online", publishedVersionId: 3 })).toBe("live");
  });

  test("a version is a draft until it has been live, whatever its place in the history", () => {
    expect(versionState({ id: 1, publishedAt: 100 }, 1)).toBe("live");
    expect(versionState({ id: 3, publishedAt: 90 }, 1)).toBe("earlier");
    expect(versionState({ id: 2, publishedAt: null }, 1)).toBe("draft");
    expect(versionState({ id: 2, publishedAt: null }, null)).toBe("draft");
    expect(versionState({ id: 1, publishedAt: 0 }, 2)).toBe("earlier");
  });
});

describe("accounts", () => {
  test("password length counts from 10 to 200", () => {
    expect(checkPassword("a".repeat(9)).ok).toBe(false);
    expect(checkPassword("a".repeat(10)).ok).toBe(true);
    expect(checkPassword("a".repeat(200)).ok).toBe(true);
    expect(checkPassword("a".repeat(201)).ok).toBe(false);
    expect(checkPassword("")).toEqual({ ok: false, message: "Use a password of 10 to 200 characters." });
  });

  test("emails are trimmed and need one @ with text on both sides", () => {
    expect(checkEmail("  Ana@Example.test ")).toEqual({ ok: true, email: "Ana@Example.test" });
    for (const bad of ["", "ana", "@example.test", "ana@", "a@b@c", "a b@example.test", "a@b\nc", `${"a".repeat(250)}@b.test`]) {
      expect([bad, checkEmail(bad).ok]).toEqual([bad, false]);
    }
  });
});
