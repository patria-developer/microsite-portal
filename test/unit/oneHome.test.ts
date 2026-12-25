// A rule written twice drifts apart: each of these patterns is written once under src/.
import { expect, test } from "bun:test";
import { readFileSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";

const SRC = resolve(import.meta.dir, "../../src");
const sources = readdirSync(SRC, { recursive: true, encoding: "utf8" })
  .filter((f) => f.endsWith(".ts"))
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
