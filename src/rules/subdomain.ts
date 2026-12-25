import { ADMIN_LABEL, LABEL_CHARACTERS, MAX_LABEL_LENGTH, PUNYCODE_PREFIX } from "./hosts";
import { checkTitle } from "./title";

export const RESERVED_NAMES: readonly string[] = ["www", "admin", "mail", "api", ADMIN_LABEL];

export type NameProblem = "bad-characters" | "too-long" | "edge-hyphen" | "punycode" | "reserved" | "taken";
export type NameCheck = { ok: true; name: string } | { ok: false; code: NameProblem; message: string };

export function checkSubdomainName(input: string, isTaken: (name: string) => boolean): NameCheck {
  const name = input.trim().toLowerCase();
  const refuse = (code: NameProblem, message: string): NameCheck => ({ ok: false, code, message });
  const offer = () => `“${suggestSubdomainName(name, isTaken)}” is free.`;

  if (!LABEL_CHARACTERS.test(name)) return refuse("bad-characters", "Use only lowercase letters, digits and hyphens.");
  if (name.length > MAX_LABEL_LENGTH) {
    return refuse("too-long", `The name can have at most ${MAX_LABEL_LENGTH} characters. This one has ${name.length}.`);
  }
  if (name.startsWith("-") || name.endsWith("-")) return refuse("edge-hyphen", "The name cannot start or end with a hyphen.");
  if (name.startsWith(PUNYCODE_PREFIX)) return refuse("punycode", `The name cannot start with “${PUNYCODE_PREFIX}”.`);
  if (RESERVED_NAMES.includes(name)) return refuse("reserved", `“${name}” is reserved. ${offer()}`);
  if (isTaken(name)) return refuse("taken", `“${name}” is already used by another site. ${offer()}`);
  return { ok: true, name };
}

const trimHyphens = (s: string) => s.replace(/^-+|-+$/g, "");

/** A free name made from any text. It always passes checkSubdomainName. */
export function suggestSubdomainName(text: string, isTaken: (name: string) => boolean): string {
  const plain = text.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase();
  const joined = trimHyphens(plain.replace(/[^a-z0-9]+/g, "-"));
  const base = trimHyphens(joined.slice(0, MAX_LABEL_LENGTH)) || "site";

  let name = base;
  for (let n = 2; RESERVED_NAMES.includes(name) || isTaken(name); n++) {
    const suffix = `-${n}`;
    name = trimHyphens(base.slice(0, MAX_LABEL_LENGTH - suffix.length)) + suffix;
  }
  return name;
}

/** The name a site gets when the name field is left empty. A title that is refused does not name anything. */
export function nameFromTitle(title: string, isTaken: (name: string) => boolean): string {
  const check = checkTitle(title);
  return suggestSubdomainName(check.ok ? check.title : "", isTaken);
}
