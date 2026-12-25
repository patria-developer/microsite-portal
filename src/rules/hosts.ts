export type HostKind = { kind: "admin" } | { kind: "site"; name: string } | { kind: "unknown" };

/** The label of the admin host under the install domain. */
export const ADMIN_LABEL = "portal";

/** What any one label of a host name, and so any site name, is made of. */
export const LABEL_CHARACTERS = /^[a-z0-9-]+$/;
export const MAX_LABEL_LENGTH = 63;
export const PUNYCODE_PREFIX = "xn--";

const UNKNOWN: HostKind = { kind: "unknown" };

/** Decides from the Host header text alone. Everything accepted here also parses as a URL. */
export function classifyHost(hostHeader: string | null, baseDomain: string): HostKind {
  const parts = /^([a-z0-9.-]+)(?::([0-9]{1,5}))?$/i.exec(hostHeader ?? "");
  if (!parts || Number(parts[2] ?? 0) > 65535) return UNKNOWN;
  const host = parts[1]!.toLowerCase().replace(/\.$/, "");
  const suffix = `.${baseDomain}`;
  if (!host.endsWith(suffix)) return UNKNOWN;
  const label = host.slice(0, -suffix.length);
  // A label starting with xn-- can never be a site, and a broken one does not parse as a URL.
  if (!LABEL_CHARACTERS.test(label) || label.length > MAX_LABEL_LENGTH || label.startsWith(PUNYCODE_PREFIX)) return UNKNOWN;
  return label === ADMIN_LABEL ? { kind: "admin" } : { kind: "site", name: label };
}
