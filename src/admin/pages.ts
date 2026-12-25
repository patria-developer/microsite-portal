import { siteOrigin } from "../config";
import {
  ACTIVITY_COLUMNS,
  ACTIVITY_LABELS,
  SITE_COLUMNS,
  SITE_TABLES,
  activityLabel,
  isActivityAction,
  listUsers,
  listVersions,
  maxUploadBytes,
  type Activity,
  type Site,
  type User,
} from "../db";
import { ADMIN_LABEL } from "../rules/hosts";
import { can, permissionLines } from "../rules/permissions";
import { siteOrder } from "../rules/siteFilter";
import { siteState, versionState, waitingNumber } from "../rules/state";
import { MB } from "../rules/upload";
import type { App } from "../server";
import { barOf } from "../ui/bar";
import type { Stamp } from "../ui/kit/Time";
import { render } from "../ui/render";
import { NOTHING_MATCHES } from "../ui/words";

// Each function here picks, field by field, what one page shows. Never a row as it comes from the database.

/** What follows a site's name in its address. */
const domainOf = (app: App) => new URL(siteOrigin(app.config, ADMIN_LABEL)).host.slice(ADMIN_LABEL.length);

/** A stored time that is not a number must not take the page down. */
const stamp = (seconds: number): Stamp => (Number.isNaN(new Date(seconds * 1000).getTime()) ? null : seconds);

export const loginPage = (status: number, app: App, email = "", error?: string) =>
  render(status, "login", { name: ADMIN_LABEL, domain: domainOf(app), email, error });

export const accountView = (status: number, user: User, error?: string, changed = false) =>
  render(status, "account", { bar: barOf(user), email: user.email, may: permissionLines(user), error, changed });

export const settingsView = (status: number, app: App, user: User, extra: { typed?: string; error?: string } = {}) =>
  render(status, "settings", { bar: barOf(user), value: extra.typed ?? String(maxUploadBytes(app.db) / MB), maxBytes: maxUploadBytes(app.db), error: extra.error });

export const kitView = (user: User) => render(200, "kit", { bar: barOf(user) });

const PAGE_SIZE = 100;

export function activityView(app: App, user: User, query: URLSearchParams): Response {
  const q = query.get("q") ?? "";
  const wanted = query.get("action") ?? "";
  const action = isActivityAction(wanted) ? wanted : "";
  const number = /^[1-9][0-9]{0,8}$/.test(query.get("page") ?? "") ? Number(query.get("page")) : 1;

  // instr, so that % and _ in the text are ordinary characters.
  const where = `WHERE (?1 = '' OR instr(lower(actor_email || ' ' || coalesce(site_name, '') || ' ' || detail), lower(?1)) > 0)
    AND (?2 = '' OR action = ?2)`;
  const rows = app.db
    .query<Activity, [string, string, number]>(
      `SELECT ${ACTIVITY_COLUMNS} FROM activity ${where} ORDER BY id DESC LIMIT ${PAGE_SIZE + 1} OFFSET ?3`,
    )
    .all(q.trim(), action, (number - 1) * PAGE_SIZE);
  const link = (n: number) => `/activity?${new URLSearchParams({ q, action, page: String(n) })}`;

  return render(200, "activity", {
    bar: barOf(user),
    q,
    action,
    actions: Object.entries(ACTIVITY_LABELS),
    rows: rows.slice(0, PAGE_SIZE).map((a) => ({ at: stamp(a.at), who: a.actorEmail, what: activityLabel(a.action), site: a.siteName, detail: a.detail })),
    empty: number > 1 ? "No more activity." : q.trim() || action ? NOTHING_MATCHES : "No activity yet.",
    newer: number > 1 ? link(number - 1) : null,
    older: rows.length > PAGE_SIZE ? link(number + 1) : null,
  });
}

type ListRow = Site & {
  liveNumber: number | null;
  changedAt: number;
  changedBy: string | null;
  newestId: number | null;
  newestNumber: number | null;
  newestPublishedAt: number | null;
};

export function siteListView(app: App, user: User, query: URLSearchParams): Response {
  const wanted = query.get("state");
  const state = wanted === "live" || wanted === "unpublished" || wanted === "offline" ? wanted : "";
  const sort = siteOrder(query.get("sort"));
  const rows = app.db
    .query<ListRow, []>(
      `SELECT ${SITE_COLUMNS},
         coalesce((SELECT max(at) FROM activity WHERE site_id = s.id), s.created_at) AS changedAt,
         (SELECT actor_email FROM activity WHERE site_id = s.id ORDER BY at DESC, id DESC LIMIT 1) AS changedBy,
         n.id AS newestId, n.number AS newestNumber, n.published_at AS newestPublishedAt
       FROM ${SITE_TABLES}
       LEFT JOIN versions n ON n.id = (SELECT id FROM versions WHERE site_id = s.id ORDER BY number DESC LIMIT 1)
       ORDER BY s.id`,
    )
    .all();

  return render(200, "board", {
    bar: barOf(user),
    domain: domainOf(app),
    sites: rows.map((s) => ({
      id: s.id,
      name: s.name,
      title: s.title,
      state: siteState(s),
      liveNumber: s.liveNumber,
      waiting:
        s.newestId === null ? null : waitingNumber({ id: s.newestId, number: s.newestNumber!, publishedAt: s.newestPublishedAt }, s.publishedVersionId),
      changedAt: stamp(s.changedAt),
      changedBy: s.changedBy,
    })),
    q: query.get("q") ?? "",
    state,
    sort,
    canCreate: can(user, "site.create"),
  });
}

export function newSiteView(
  status: number,
  app: App,
  user: User,
  typed: { title?: string; name?: string; errors?: { title?: string; name?: string; file?: string } } = {},
): Response {
  return render(status, "newSite", {
    bar: barOf(user),
    domain: domainOf(app),
    maxBytes: maxUploadBytes(app.db),
    title: typed.title ?? "",
    name: typed.name ?? "",
    taken: app.db.query<{ name: string }, []>("SELECT name FROM sites ORDER BY name").all().map((s) => s.name),
    errors: typed.errors ?? {},
    // A browser never sends a chosen file back, so a form that was refused asks for it again.
    refused: status === 422,
  });
}

export function siteView(
  status: number,
  app: App,
  user: User,
  site: Site,
  extra: { fileError?: string; preview?: { url: string; expiresAt: number; number: number } } = {},
): Response {
  const versions = listVersions(app.db, site.id);
  const recent = app.db
    .query<Activity, [number]>(`SELECT ${ACTIVITY_COLUMNS} FROM activity WHERE site_id = ? ORDER BY id DESC LIMIT 20`)
    .all(site.id);
  const all = app.db.query<Site, []>(`SELECT ${SITE_COLUMNS} FROM ${SITE_TABLES} ORDER BY s.name`).all();

  return render(status, "site", {
    bar: barOf(user),
    domain: domainOf(app),
    site: {
      id: site.id,
      name: site.name,
      title: site.title,
      state: siteState(site),
      liveNumber: versions.find((v) => v.id === site.publishedVersionId)?.number ?? null,
      url: siteState(site) === "live" ? `${siteOrigin(app.config, site.name)}/` : null,
    },
    sites: all.map((s) => ({ id: s.id, name: s.name, state: siteState(s) })),
    versions: versions.map((v) => ({
      id: v.id,
      number: v.number,
      fileName: v.fileName,
      sizeBytes: v.sizeBytes,
      createdAt: stamp(v.createdAt),
      by: v.uploadedBy,
      state: versionState(v, site.publishedVersionId),
    })),
    activity: recent.map((a) => ({ at: stamp(a.at), who: a.actorEmail, what: activityLabel(a.action), detail: a.detail })),
    may: {
      create: can(user, "site.create"),
      preview: can(user, "preview.create"),
      publish: can(user, "version.publish"),
      offline: can(user, "site.offline"),
      delete: can(user, "site.delete"),
    },
    maxBytes: can(user, "version.upload") ? maxUploadBytes(app.db) : null,
    fileError: extra.fileError,
    preview: extra.preview,
  });
}

export const deleteSiteView = (user: User, site: Site) =>
  render(200, "deleteSite", { bar: barOf(user), id: site.id, name: site.name, title: site.title });

export function teamView(
  status: number,
  app: App,
  user: User,
  extra: { q?: string; errors?: string[]; added?: { email: string; canPrepare: boolean; canPublish: boolean } } = {},
): Response {
  const q = extra.q ?? "";
  const users = listUsers(app.db);
  const needle = q.trim().toLowerCase();
  return render(status, "team", {
    bar: barOf(user),
    q,
    people: users
      .filter((u) => u.email.toLowerCase().includes(needle))
      .map((u) => ({ id: u.id, email: u.email, owner: u.role === "owner", canPrepare: u.canPrepare, canPublish: u.canPublish })),
    noMembers: users.every((u) => u.role === "owner"),
    errors: extra.errors ?? [],
    added: extra.added ?? { email: "", canPrepare: false, canPublish: false },
  });
}
