import { expect, test } from "bun:test";
import { checkTitle } from "../../src/rules/title";

test("a title is trimmed and holds 1 to 100 characters", () => {
  const message = "Enter a title of 1 to 100 characters.";
  expect(checkTitle("  Festival  ")).toEqual({ ok: true, title: "Festival" });
  expect(checkTitle("é".repeat(100))).toEqual({ ok: true, title: "é".repeat(100) });
  // Counted in characters, not in UTF-16 units.
  expect(checkTitle("😀".repeat(100)).ok).toBe(true);
  for (const bad of ["", "   ", "a".repeat(101)]) expect(checkTitle(bad)).toEqual({ ok: false, message });
});
