// Every text and button colour pair of the stylesheet, in both modes, read from the file itself.
import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const css = readFileSync(resolve(import.meta.dir, "../../src/ui/kit/kit.css"), "utf8");
const block = (selector: RegExp) =>
  Object.fromEntries([...css.match(selector)![0].matchAll(/--([a-z0-9-]+): (#[0-9a-f]{6})/g)].map((m) => [m[1]!, m[2]!]));
const light = block(/^:root \{[\s\S]*?\n\}/m);
const chosen = block(/^:root\[data-theme="dark"\] \{[\s\S]*?\n\}/m);
const system = block(/:root:not\(\[data-theme="light"\]\) \{[\s\S]*?\}/);

const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const mix = (a: string, b: string, part: number) =>
  `#${rgb(a).map((v, i) => Math.round(v * part + rgb(b)[i]! * (1 - part)).toString(16).padStart(2, "0")).join("")}`;
function luminance(hex: string): number {
  const [r, g, b] = rgb(hex).map((v) => v / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}
function ratio(a: string, b: string): number {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);
  return (x! + 0.05) / (y! + 0.05);
}

test("the two ways into dark mode set the same colours", () => expect(system).toEqual(chosen));

test.each([["light", light], ["dark", { ...light, ...chosen }]] as const)("%s: text is 4.5 to 1, lamps and edges 3 to 1", (_, t) => {
  const onLit = t["on-lit"]!;
  const lit = t.lit!;
  const text: [string, string, string][] = [
    ["text on paper", t.ink!, t.paper!],
    ["text on ground", t.ink!, t.ground!],
    ["quiet text on paper", t["ink-2"]!, t.paper!],
    ["quiet text on ground", t["ink-2"]!, t.ground!],
    ["link on paper", t.link!, t.paper!],
    ["link on ground", t.link!, t.ground!],
    ["refusal and stop button", t.stop!, t.paper!],
    ["stop button under the pointer", t.paper!, t.stop!],
    ["text on lit", onLit, lit],
    ["primary button under the pointer", onLit, t["lit-deep"]!],
    ["plate domain on lit", mix(onLit, lit, 0.78), lit],
    ["live version's line on lit", mix(onLit, lit, 0.8), lit],
    ["solid button", lit, onLit],
    ["solid button under the pointer", lit, "#000000"],
    ["button under the pointer on lit", onLit, mix(onLit, lit, 0.12)],
    ["bar text", t["on-bar"]!, t.bar!],
    ["bar quiet text", t["on-bar-2"]!, t.bar!],
  ];
  const marks: [string, string, string][] = [
    ["live lamp", t.live!, t.paper!],
    ["lamp ring", t["ink-2"]!, t.paper!],
    ["lamp on a lit plate", onLit, lit],
    ["field edge", t["ink-2"]!, t.paper!],
    ["nav underline", lit, t.bar!],
    ["focus ring on paper", t.link!, t.paper!],
    ["focus ring on ground", t.link!, t.ground!],
  ];
  const low = [...text.map((p) => [...p, 4.5] as const), ...marks.map((p) => [...p, 3] as const)]
    .filter(([, a, b, min]) => !(ratio(a, b) >= min))
    .map(([what, a, b, min]) => `${what}: ${ratio(a, b).toFixed(2)}, needs ${min}`);
  expect(low).toEqual([]);
});
