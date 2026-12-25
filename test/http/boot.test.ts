import { expect, setDefaultTimeout, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { connect, createServer } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { startPortal } from "./harness";

setDefaultTimeout(30_000);
const MAIN = resolve(import.meta.dir, "../../src/main.ts");

const freePort = () =>
  new Promise<number>((done) => {
    const s = createServer().listen(0, "127.0.0.1", () => {
      const { port } = s.address() as { port: number };
      s.close(() => done(port));
    });
  });
const isOpen = (port: number) =>
  new Promise<boolean>((done) => {
    const s = connect(port, "127.0.0.1", () => (s.destroy(), done(true)));
    s.on("error", () => done(false));
  });

async function inTempDir(run: (dir: string) => Promise<void>) {
  const dir = mkdtempSync(join(tmpdir(), "portal-boot-"));
  try {
    await run(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }
}

/** Runs src/main.ts in an empty folder, so that no .env file is picked up. */
const main = (cwd: string, env: Record<string, string>) =>
  Bun.spawn([process.execPath, MAIN], {
    cwd,
    env: {
      ...process.env,
      BASE_DOMAIN: "example.test",
      PUBLIC_SCHEME: "http",
      PUBLIC_PORT: "",
      DATA_DIR: join(cwd, "data"),
      OWNER_EMAIL: "owner@example.test",
      OWNER_PASSWORD: "owner password 1",
      ...env,
    },
    stdout: "pipe",
    stderr: "pipe",
  });

test("main.ts names every wrong setting, exits with a failure and opens no port", () =>
  inTempDir(async (dir) => {
    const port = await freePort();
    const run = main(dir, { BASE_DOMAIN: "https://x", PORT: String(port), OWNER_PASSWORD: "short" });
    expect(await run.exited).not.toBe(0);
    const message = await new Response(run.stderr).text();
    expect(message).toContain("BASE_DOMAIN");
    expect(message).toContain("OWNER_PASSWORD");
    expect(await isOpen(port)).toBe(false);
  }));

test("main.ts listens once everything is right", () =>
  inTempDir(async (dir) => {
    const port = await freePort();
    const run = main(dir, { PORT: String(port) });
    try {
      const first = await run.stdout.getReader().read();
      expect(new TextDecoder().decode(first.value)).toContain("http://portal.example.test");
      expect((await fetch(`http://127.0.0.1:${port}/healthz`)).status).toBe(200);
    } finally {
      run.kill();
      await run.exited;
    }
  }));

test("a data folder that cannot be written is named", () =>
  inTempDir(async (dir) => {
    writeFileSync(join(dir, "file"), "in the way");
    const dataDir = join(dir, "file", "data");
    await expect(startPortal({ dataDir })).rejects.toThrow(dataDir);
  }));

test("a start that failed leaves no owner, and once one exists the owner settings are ignored", () =>
  inTempDir(async (dataDir) => {
    await expect(startPortal({ dataDir, env: { OWNER_PASSWORD: "short" } })).rejects.toThrow("OWNER_PASSWORD");
    const first = await startPortal({ dataDir });
    await first.stop();
    // The harness signs in with the settings it passes, so a changed password shows they were not applied.
    await expect(startPortal({ dataDir, env: { OWNER_PASSWORD: "another password" } })).rejects.toThrow("401");
    const again = await startPortal({ dataDir });
    await again.stop();
  }));

test("second failed first start still names both", () =>
  inTempDir(async (dataDir) => {
    await expect(startPortal({ dataDir, env: { OWNER_PASSWORD: "short" } })).rejects.toThrow("OWNER_PASSWORD");
    const second = startPortal({ dataDir, env: { OWNER_PASSWORD: "short", BASE_DOMAIN: "https://x" } });
    await expect(second).rejects.toThrow(/BASE_DOMAIN[\s\S]*OWNER_PASSWORD/);
    // Once there is an owner, only the other setting is named.
    await (await startPortal({ dataDir })).stop();
    const later = await startPortal({ dataDir, env: { OWNER_PASSWORD: "short", BASE_DOMAIN: "https://x" } }).catch((e: Error) => e.message);
    expect(later).toContain("BASE_DOMAIN");
    expect(later).not.toContain("OWNER_PASSWORD");
  }));
