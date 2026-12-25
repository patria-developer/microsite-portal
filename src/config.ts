import { resolve } from "node:path";
import { checkEmail, checkPassword } from "./rules/account";
import { ADMIN_LABEL } from "./rules/hosts";

export type Env = Record<string, string | undefined>;
export type Config = {
  baseDomain: string;
  publicScheme: "http" | "https";
  publicPort: number | null;
  port: number;
  dataDir: string;
};

export class SettingsError extends Error {
  constructor(readonly problems: string[]) {
    super(["The portal cannot start. Fix these settings:", ...problems.map((p) => `- ${p}`)].join("\n"));
  }
}

export const dataDirOf = (env: Env): string => resolve(env.DATA_DIR || "./data");

function domainProblem(domain: string): string | null {
  const example = "Give the bare install domain, e.g. example.com.";
  if (!domain) return `not set. ${example}`;
  if (/[^\x20-\x7e]/.test(domain)) return "has non-ASCII letters. Use the xn-- form of the domain.";
  const labels = domain.split(".");
  const wellFormed =
    domain.length <= 253 &&
    labels.every((l) => /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/.test(l)) &&
    !/^[0-9]+$/.test(labels.at(-1)!) &&
    URL.canParse(`https://${ADMIN_LABEL}.${domain}`);
  if (!wellFormed) return `“${domain}” is not a domain name: no scheme, path, port, “*.”, trailing dot or IP address. ${example}`;
  if (labels.length === 1 && domain !== "localhost") return `“${domain}” has a single label. ${example}`;
  return null;
}

export function loadConfig(env: Env): Config {
  const problems: string[] = [];
  const number = (name: string, value: string, min: number) => {
    const n = /^[0-9]{1,5}$/.test(value) ? Number(value) : -1;
    if (n < min || n > 65535) problems.push(`${name}: “${value}” is not a port. Use a number from ${min} to 65535.`);
    return n;
  };

  const baseDomain = (env.BASE_DOMAIN ?? "").toLowerCase();
  const domain = domainProblem(baseDomain);
  if (domain) problems.push(`BASE_DOMAIN: ${domain}`);
  const publicScheme = env.PUBLIC_SCHEME || "https";
  if (publicScheme !== "http" && publicScheme !== "https") problems.push("PUBLIC_SCHEME: use https, or http for local development.");
  const publicPort = env.PUBLIC_PORT ? number("PUBLIC_PORT", env.PUBLIC_PORT, 1) : null;
  const port = number("PORT", env.PORT || "4400", 0);

  if (problems.length) throw new SettingsError(problems);
  return { baseDomain, publicScheme: publicScheme as Config["publicScheme"], publicPort, port, dataDir: dataDirOf(env) };
}

/** OWNER_EMAIL and OWNER_PASSWORD matter only while no owner exists. */
export function ownerProblems(env: Env): string[] {
  const problems: string[] = [];
  const email = checkEmail(env.OWNER_EMAIL ?? "");
  if (!email.ok) problems.push(`OWNER_EMAIL: ${email.message} It names the first account.`);
  const password = checkPassword(env.OWNER_PASSWORD ?? "");
  if (!password.ok) problems.push(`OWNER_PASSWORD: ${password.message} It is the password of the first account.`);
  return problems;
}

function originOf(cfg: Config, label: string): string {
  const port = cfg.publicPort === null ? "" : `:${cfg.publicPort}`;
  return new URL(`${cfg.publicScheme}://${label}.${cfg.baseDomain}${port}`).origin;
}
export const adminOrigin = (cfg: Config): string => originOf(cfg, ADMIN_LABEL);
export const siteOrigin = (cfg: Config, name: string): string => originOf(cfg, name);
