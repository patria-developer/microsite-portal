import { expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openDatabase } from "../../src/db";

test("a new connection waits for a lock, and there is room for one owner only", () => {
  const dir = mkdtempSync(join(tmpdir(), "portal-db-"));
  const db = openDatabase(dir);
  try {
    expect(db.query("PRAGMA busy_timeout").get()).toEqual({ timeout: 5000 });
    const owner = (email: string) =>
      db.query("INSERT INTO users (email, password_hash, role, can_prepare, can_publish, created_at) VALUES (?, 'x', 'owner', 1, 1, 0)").run(email);
    owner("one@example.test");
    expect(() => owner("two@example.test")).toThrow("UNIQUE");
  } finally {
    db.close();
    rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }
});
