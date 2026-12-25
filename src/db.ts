import { Database } from "bun:sqlite";
import { accessSync, constants, mkdirSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { DEFAULT_MAX_UPLOAD_BYTES } from "./rules/upload";

export type UserRow = { id: number; email: string; password_hash: string; role: "owner" | "member"; can_prepare: number; can_publish: number };
export type User = { id: number; email: string; passwordHash: string; role: "owner" | "member"; canPrepare: boolean; canPublish: boolean };
export type Site = { id: number; name: string; title: string; status: "online" | "offline"; publishedVersionId: number | null };
export type Version = {
  id: number;
  siteId: number;
  number: number;
  fileName: string;
  sizeBytes: number;
  sha256: string;
  uploadedBy: string;
  createdAt: number;
  publishedAt: number | null;
};
export type Activity = { at: number; actorEmail: string; action: string; siteId: number | null; siteName: string | null; detail: string };

/** The codes the log stores, each with the words the pages show for it. */
export const ACTIVITY_LABELS = {
  "signed-in": "Signed in",
  "site-created": "Created the site",
  "version-uploaded": "Uploaded a version",
  "preview-link-created": "Created a preview link",
  published: "Published",
  restored: "Restored",
  "site-taken-offline": "Took the site offline",
  "site-put-online": "Put the site online",
  "site-deleted": "Deleted the site",
  "member-added": "Added a member",
  "member-changed": "Changed a member's permissions",
  "member-removed": "Removed a member",
  "limit-changed": "Changed the upload limit",
  "password-changed": "Changed a password",
} as const;
export type ActivityAction = keyof typeof ACTIVITY_LABELS;
export const isActivityAction = (code: string): code is ActivityAction => Object.hasOwn(ACTIVITY_LABELS, code);
/** A code this version does not know is shown as it is. */
export const activityLabel = (code: string): string => (isActivityAction(code) ? ACTIVITY_LABELS[code] : code);

export const nowSeconds = (): number => Math.floor(Date.now() / 1000);

export const databasePath = (dataDir: string): string => join(dataDir, "portal.db");
export const siteDir = (dataDir: string, siteId: number): string => join(dataDir, "sites", String(siteId));
export const versionPath = (dataDir: string, siteId: number, versionId: number): string =>
  join(siteDir(dataDir, siteId), `${versionId}.html`);

const migrationsDir = join(import.meta.dir, "migrations");

export function openDatabase(dataDir: string): Database {
  let db: Database;
  try {
    mkdirSync(dataDir, { recursive: true });
    accessSync(dataDir, constants.W_OK);
    db = new Database(databasePath(dataDir));
  } catch (e) {
    throw new Error(`The data folder ${dataDir} cannot be written. Set DATA_DIR to a folder the portal may write to. (${(e as Error).message})`);
  }
  try {
    migrate(db, dataDir);
  } catch (e) {
    db.close();
    throw e;
  }
  return db;
}

function migrate(db: Database, dataDir: string): void {
  const files = readdirSync(migrationsDir).filter((f) => f.endsWith(".sql")).sort();
  const latest = files.length;
  const current = () => db.query<{ user_version: number }, []>("PRAGMA user_version").get()!.user_version;
  db.run("PRAGMA busy_timeout = 5000");
  // Checked before anything is written.
  if (current() > latest) {
    throw new Error(`The database in ${dataDir} comes from a newer version of the portal (schema ${current()}, this one knows ${latest}). Update the portal.`);
  }
  db.run("PRAGMA foreign_keys = ON");
  for (const file of files) {
    const version = Number.parseInt(file, 10);
    write(db, () => {
      if (current() >= version) return;
      db.run(readFileSync(join(migrationsDir, file), "utf8"));
      db.run(`PRAGMA user_version = ${version}`);
    });
  }
}

/** One change: nothing inside may await. Takes the write lock at once, so a second writer waits instead of failing. */
export const write = <T>(db: Database, change: () => T): T => db.transaction(change).immediate();

const toUser = (r: UserRow): User => ({
  id: r.id,
  email: r.email,
  passwordHash: r.password_hash,
  role: r.role,
  canPrepare: r.can_prepare === 1,
  canPublish: r.can_publish === 1,
});

export function findUser(db: Database, id: number): User | null {
  const row = db.query<UserRow, [number]>("SELECT * FROM users WHERE id = ?").get(id);
  return row && toUser(row);
}
export function findUserByEmail(db: Database, email: string): User | null {
  const row = db.query<UserRow, [string]>("SELECT * FROM users WHERE email = ?").get(email);
  return row && toUser(row);
}
export const listUsers = (db: Database): User[] =>
  db.query<UserRow, []>("SELECT * FROM users ORDER BY role = 'owner' DESC, email").all().map(toUser);
export const hasOwner = (db: Database): boolean => db.query("SELECT 1 FROM users WHERE role = 'owner'").get() !== null;

/** Looks without creating or migrating anything: no database, or one without its tables, has no owner. */
export function ownerExists(dataDir: string): boolean {
  try {
    const db = new Database(databasePath(dataDir), { readonly: true });
    try {
      return hasOwner(db);
    } finally {
      db.close();
    }
  } catch {
    return false;
  }
}

// The published version comes from its own row: when that row is missing, nothing is published.
export const SITE_COLUMNS = "s.id, s.name, s.title, s.status, v.id AS publishedVersionId, v.number AS liveNumber";
export const SITE_TABLES = "sites s LEFT JOIN versions v ON v.id = s.published_version_id AND v.site_id = s.id";
const SITE = `SELECT ${SITE_COLUMNS} FROM ${SITE_TABLES}`;
export const findSite = (db: Database, id: number) => db.query<Site, [number]>(`${SITE} WHERE s.id = ?`).get(id);
export const findSiteByName = (db: Database, name: string) => db.query<Site, [string]>(`${SITE} WHERE s.name = ?`).get(name);
export const isNameTaken = (db: Database, name: string): boolean => findSiteByName(db, name) !== null;

const VERSION = `SELECT id, site_id AS siteId, number, file_name AS fileName, size_bytes AS sizeBytes, sha256,
  uploaded_by_email AS uploadedBy, created_at AS createdAt, published_at AS publishedAt FROM versions`;
/** Only a version of this site: an id from another site is not found. */
export const findVersion = (db: Database, siteId: number, versionId: number) =>
  db.query<Version, [number, number]>(`${VERSION} WHERE id = ? AND site_id = ?`).get(versionId, siteId);
export const listVersions = (db: Database, siteId: number) =>
  db.query<Version, [number]>(`${VERSION} WHERE site_id = ? ORDER BY number DESC`).all(siteId);

export function maxUploadBytes(db: Database): number {
  const row = db.query<{ value: string }, []>("SELECT value FROM settings WHERE key = 'max_upload_bytes'").get();
  return row ? Number(row.value) : DEFAULT_MAX_UPLOAD_BYTES;
}

export function logActivity(
  db: Database,
  entry: { actor: string; action: ActivityAction; site?: { id: number; name: string }; detail?: string },
): void {
  db.query("INSERT INTO activity (at, actor_email, action, site_id, site_name, detail) VALUES (?, ?, ?, ?, ?, ?)").run(
    nowSeconds(),
    entry.actor,
    entry.action,
    entry.site?.id ?? null,
    entry.site?.name ?? null,
    entry.detail ?? "",
  );
}

export const ACTIVITY_COLUMNS = "at, actor_email AS actorEmail, action, site_id AS siteId, site_name AS siteName, detail";
