// A rule written twice drifts apart: each of these patterns is written once under src/.
import { expect, test } from "bun:test";
import { readFileSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";

const SRC = resolve(import.meta.dir, "../../src");
const sources = readdirSync(SRC, { recursive: true, encoding: "utf8" })
  .filter((f) => /\.tsx?$/.test(f))
  .map((f) => readFileSync(join(SRC, f), "utf8"))
  .join("\n");

test.each([
  ["the characters of a label", /\^\[a-z0-9-\]/g],
  ["the length of a label", /(?<![0-9])63(?![0-9])/g],
  ["the punycode prefix", /"xn--"/g],
  ["the shape of an id", /\[1-9\]\[0-9\]\{0,14\}/g],
])("%s is defined once", (_, pattern) => {
  expect(sources.match(pattern)).toHaveLength(1);
});

// The script of the pages takes each rule from its home, and holds no sentence of its own for one.
test("the pages import the rules they check early, and restate none", () => {
  const ui = readdirSync(join(SRC, "ui"), { recursive: true, encoding: "utf8" })
    .filter((f) => /\.tsx?$/.test(f))
    .map((f) => readFileSync(join(SRC, "ui", f), "utf8"))
    .join("\n");
  for (const rule of ["subdomain", "upload", "title", "siteFilter", "timeWords", "account"]) {
    expect([rule, ui.includes(`rules/${rule}"`)]).toEqual([rule, true]);
  }
  for (const sentence of ["Drop one file at a time.", "Choose an HTML file to upload.", "Use a password of", "cannot start or end with a hyphen"]) {
    expect([sentence, ui.includes(sentence), sources.split(sentence).length - 1]).toEqual([sentence, false, 1]);
  }
});

// A sentence on a page is written once. Sentences are what ends in a full stop: in quotes of any of the
// three kinds, or between tags.
const SENTENCE = /"([A-Z][^"\n]* [^"\n]*\.)"|'([A-Z][^'\n]* [^'\n]*\.)'|`([A-Z][^`\n]* [^`\n]*\.)`|(?:>|^)[ \t]*([A-Z][^<>{}"`;=\n]* [^<>{}"`;=\n]*\.)[ \t]*(?:<|\r?$)/gm;
const sentencesIn = (code: string) =>
  [...code.replace(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm, "").matchAll(SENTENCE)].map((m) => (m[1] ?? m[2] ?? m[3] ?? m[4])!);

test.each([
  ["double quotes", `const a = "Choose a file.";`],
  ["single quotes", `const a = 'Choose a file.';`],
  ["a template string", "const a = `Choose a file.`;"],
  ["a line between tags", "<p>\n  Choose a file.\n</p>"],
])("a sentence in %s is seen", (_, code) => {
  expect(sentencesIn(code)).toEqual(["Choose a file."]);
});

test("no sentence of the pages is written twice", () => {
  const files = readdirSync(join(SRC, "ui"), { recursive: true, encoding: "utf8" }).filter((f) => /\.tsx?$/.test(f));
  const seen = new Map<string, string[]>();
  for (const file of files) {
    for (const sentence of sentencesIn(readFileSync(join(SRC, "ui", file), "utf8"))) seen.set(sentence, [...(seen.get(sentence) ?? []), file]);
  }
  // Proof that the pattern finds them.
  expect(seen.size).toBeGreaterThan(8);
  expect([...seen].filter(([, where]) => where.length > 1)).toEqual([]);
});
