import { describe, expect, test } from "bun:test";
import { SettingsError, adminOrigin, loadConfig, ownerProblems, siteOrigin } from "../../src/config";

const env = { BASE_DOMAIN: "Example.TEST" };

describe("loadConfig", () => {
  test("defaults, with the domain lowercased", () => {
    const cfg = loadConfig(env);
    expect([cfg.baseDomain, cfg.publicScheme, cfg.publicPort, cfg.port]).toEqual(["example.test", "https", null, 4400]);
    expect(cfg.dataDir.endsWith("data")).toBe(true);
  });

  test.each(["localhost", "example.com", "sites.example.co.id", "xn--bcher-kva.example"])("%s is an install domain", (BASE_DOMAIN) => {
    expect(loadConfig({ BASE_DOMAIN }).baseDomain).toBe(BASE_DOMAIN);
  });

  test.each(["xn--.example", "a.0x1f", "-a.example", "a-.example", "a_b.example", "example.test."])("%s is refused", (BASE_DOMAIN) => {
    expect(() => loadConfig({ BASE_DOMAIN })).toThrow(SettingsError);
  });

  test("non-ASCII letters are told about the xn-- form", () => {
    expect(() => loadConfig({ BASE_DOMAIN: "bücher.example" })).toThrow("xn--");
  });

  test("every bad setting is named in one error", () => {
    expect(() => loadConfig({ PUBLIC_SCHEME: "ws", PUBLIC_PORT: "0", PORT: "65536" })).toThrow(
      /BASE_DOMAIN[\s\S]*PUBLIC_SCHEME[\s\S]*PUBLIC_PORT[\s\S]*PORT:/,
    );
  });

  test("the owner settings are checked with the account rules", () => {
    expect(ownerProblems({ OWNER_EMAIL: "a@b.test", OWNER_PASSWORD: "0123456789" })).toEqual([]);
    expect(ownerProblems({}).join(" ")).toMatch(/OWNER_EMAIL[\s\S]*OWNER_PASSWORD: Use a password of 10 to 200 characters\./);
  });
});

describe("origins", () => {
  const origins = (extra: Record<string, string>) => {
    const cfg = loadConfig({ BASE_DOMAIN: "example.test", ...extra });
    return [adminOrigin(cfg), siteOrigin(cfg, "a")];
  };
  test("a default port is dropped the way browsers drop it", () => {
    expect(origins({ PUBLIC_PORT: "443" })).toEqual(["https://portal.example.test", "https://a.example.test"]);
    expect(origins({ PUBLIC_SCHEME: "http", PUBLIC_PORT: "80" })).toEqual(["http://portal.example.test", "http://a.example.test"]);
  });
  test("another port is kept", () => {
    expect(origins({ PUBLIC_PORT: "4443" })).toEqual(["https://portal.example.test:4443", "https://a.example.test:4443"]);
  });
});
