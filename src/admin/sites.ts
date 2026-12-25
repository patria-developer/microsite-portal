import { createHash } from "node:crypto";
import { mkdirSync, rmSync, rmdirSync, unlinkSync, writeFileSync } from "node:fs";
import { siteOrigin } from "../config";
import {
  findSite,
  findVersion,
  isNameTaken,
  logActivity,
  maxUploadBytes,
  nowSeconds,
  siteDir,
  versionPath,
  type Site,
  type User,
} from "../db";
import { SMALL_FORM_BYTES, readForm } from "../http/form";
import { PREVIEW_LINK_HOURS, signPreviewToken } from "../rules/previewLink";
import { siteState, versionState } from "../rules/state";
import { checkSubdomainName, suggestSubdomainName } from "../rules/subdomain";
import { checkTitle } from "../rules/title";
import { checkUpload, tooLargeMessage } from "../rules/upload";
import { notFoundPage, unreadableFormPage } from "../views/messages";
import { deleteSiteView, newSiteView, siteListView, siteView } from "../views/sites";
import type { App } from "../server";
import { change, redirect, text, type Context } from "./context";

const MAX_FILE_NAME = 200;

export const siteList = ({ app, url, user }: Context) => siteListView(app, user!, url.searchParams);

export const newSite = ({ app, user }: Context) => newSiteView(200, app, user!);

export function showSite({ app, params, user }: Context): Response {
  const site = findSite(app.db, params.id!);
  return site ? siteView(200, app, user!, site) : notFoundPage(user);
}

type Upload = { name: string; bytes: Uint8Array };
type Undo = (() => void)[];

/** Reads an upload form and judges its file. */
async function readUpload(app: App, req: Request) {
  const maxBytes = maxUploadBytes(app.db);
  const body = await readForm(req, maxBytes + SMALL_FORM_BYTES);
  if (!body.ok) {
    return body.reason === "too-large"
      ? { form: null, upload: null, problem: tooLargeMessage(maxBytes) }
      : null;
  }
  const value = body.form.get("file");
  // A file input left empty arrives as a file without a name.
  const upload: Upload | null = value instanceof File ? { name: value.name ?? "", bytes: await value.bytes() } : null;
  const check = checkUpload(upload, { maxBytes });
  return { form: body.form, upload, problem: check.ok ? null : check.message };
}

/** Inside a transaction: the row first, then its file, so that a failed write takes the row back. */
function insertVersion(app: App, site: { id: number }, upload: Upload, actor: string, undo: Undo) {
  const number = app.db.query<{ n: number }, [number]>("SELECT coalesce(max(number), 0) + 1 AS n FROM versions WHERE site_id = ?").get(site.id)!.n;
  const id = Number(
    app.db
      .query("INSERT INTO versions (site_id, number, file_name, size_bytes, sha256, uploaded_by_email, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)")
      .run(
        site.id,
        number,
        [...upload.name].slice(0, MAX_FILE_NAME).join(""),
        upload.bytes.length,
        createHash("sha256").update(upload.bytes).digest("hex"),
        actor,
        nowSeconds(),
      ).lastInsertRowid,
  );
  const folder = siteDir(app.config.dataDir, site.id);
  if (mkdirSync(folder, { recursive: true }) !== undefined) undo.push(() => rmdirSync(folder));
  const path = versionPath(app.config.dataDir, site.id, id);
  undo.push(() => unlinkSync(path));
  writeFileSync(path, upload.bytes, { flush: true });
  return number;
}

/** A change that writes a version file. When it fails, neither the row nor a partial file stays. */
function changeWithFile(ctx: Context, run: (actor: User, undo: Undo) => Response): Response {
  const undo: Undo = [];
  try {
    return change(ctx, (actor) => run(actor, undo));
  } catch (e) {
    for (const step of undo.reverse()) {
      try {
        step();
      } catch (left) {
        // Not there means the write never got that far. Anything else leaves something behind.
        if ((left as NodeJS.ErrnoException).code !== "ENOENT") {
          console.error(`A failed upload left something behind: ${(left as Error).message}`);
        }
      }
    }
    throw e;
  }
}

export async function createSite(ctx: Context): Promise<Response> {
  const { app, req, user } = ctx;
  const read = await readUpload(app, req);
  if (!read) return unreadableFormPage(user);
  const { form, upload, problem } = read;
  if (!form) return newSiteView(422, app, user!, { errors: { file: problem! } });

  const title = checkTitle(text(form, "title"));
  const wanted = text(form, "name");
  return changeWithFile(ctx, (actor, undo) => {
    const errors: { title?: string; name?: string; file?: string } = {};
    if (!title.ok) errors.title = title.message;
    const isTaken = (name: string) => isNameTaken(app.db, name);
    let name = "";
    if (!wanted.trim()) name = suggestSubdomainName(title.ok ? title.title : "", isTaken);
    else {
      const check = checkSubdomainName(wanted, isTaken);
      if (check.ok) name = check.name;
      else errors.name = check.message;
    }
    if (problem) errors.file = problem;
    if (Object.keys(errors).length || !title.ok) return newSiteView(422, app, actor, { title: text(form, "title"), name: wanted, errors });

    const id = Number(
      app.db.query("INSERT INTO sites (name, title, status, created_at) VALUES (?, ?, 'online', ?)").run(name, title.title, nowSeconds())
        .lastInsertRowid,
    );
    insertVersion(app, { id }, upload!, actor.email, undo);
    logActivity(app.db, { actor: actor.email, action: "site-created", site: { id, name }, detail: "v1" });
    return redirect(`/sites/${id}`);
  });
}

export async function uploadVersion(ctx: Context): Promise<Response> {
  const { app, req, user, params } = ctx;
  if (!findSite(app.db, params.id!)) return notFoundPage(user);
  const read = await readUpload(app, req);
  if (!read) return unreadableFormPage(user);

  return changeWithFile(ctx, (actor, undo) => {
    const site = findSite(app.db, params.id!);
    if (!site) return notFoundPage(actor);
    if (read.problem) return siteView(422, app, actor, site, { fileError: read.problem });
    const number = insertVersion(app, site, read.upload!, actor.email, undo);
    logActivity(app.db, { actor: actor.email, action: "version-uploaded", site, detail: `v${number}` });
    return redirect(`/sites/${site.id}`);
  });
}

/** The site and the version named in the path, read inside the transaction that uses them. */
function siteAndVersion(app: App, params: Context["params"]) {
  const site = findSite(app.db, params.id!);
  const version = site && findVersion(app.db, site.id, params.vid!);
  return version ? { site: site!, version } : null;
}

export function createPreviewLink(ctx: Context): Response {
  const { app, params } = ctx;
  return change(ctx, (actor) => {
    const found = siteAndVersion(app, params);
    if (!found) return notFoundPage(actor);
    const { site, version } = found;
    const expiresAt = nowSeconds() + PREVIEW_LINK_HOURS * 3600;
    const token = signPreviewToken(app.previewKey, { versionId: version.id, expiresAt });
    logActivity(app.db, { actor: actor.email, action: "preview-link-created", site, detail: `v${version.number}` });
    const url = `${siteOrigin(app.config, site.name)}/__preview/${token}`;
    return siteView(200, app, actor, site, { preview: { url, expiresAt, number: version.number } });
  });
}

export function publishVersion(ctx: Context): Response {
  const { app, params } = ctx;
  return change(ctx, (actor) => {
    const found = siteAndVersion(app, params);
    if (!found) return notFoundPage(actor);
    const { site, version } = found;
    const state = versionState(version, site.publishedVersionId);
    if (state !== "live") {
      app.db.query("UPDATE sites SET published_version_id = ? WHERE id = ?").run(version.id, site.id);
      app.db.query("UPDATE versions SET published_at = coalesce(published_at, ?) WHERE id = ?").run(nowSeconds(), version.id);
      const action = state === "earlier" ? "restored" : "published";
      logActivity(app.db, { actor: actor.email, action, site, detail: `v${version.number}` });
    }
    return redirect(`/sites/${site.id}`);
  });
}

function setStatus(ctx: Context, status: Site["status"]): Response {
  const { app, params } = ctx;
  return change(ctx, (actor) => {
    const site = findSite(app.db, params.id!);
    if (!site) return notFoundPage(actor);
    if ((siteState(site) === "offline") !== (status === "offline")) {
      app.db.query("UPDATE sites SET status = ? WHERE id = ?").run(status, site.id);
      const action = status === "offline" ? "site-taken-offline" : "site-put-online";
      logActivity(app.db, { actor: actor.email, action, site });
    }
    return redirect(`/sites/${site.id}`);
  });
}
export const takeOffline = (ctx: Context) => setStatus(ctx, "offline");
export const putOnline = (ctx: Context) => setStatus(ctx, "online");

export function confirmDelete({ app, params, user }: Context): Response {
  const site = findSite(app.db, params.id!);
  return site ? deleteSiteView(user!, site) : notFoundPage(user);
}

export function deleteSite(ctx: Context): Response {
  const { app, params } = ctx;
  let removed = null as Site | null;
  const answer = change(ctx, (actor) => {
    const found = findSite(app.db, params.id!);
    if (!found) return notFoundPage(actor);
    app.db.query("DELETE FROM sites WHERE id = ?").run(found.id);
    logActivity(app.db, { actor: actor.email, action: "site-deleted", site: found });
    removed = found;
    return redirect("/");
  });
  if (!removed) return answer;
  const folder = siteDir(app.config.dataDir, removed.id);
  try {
    rmSync(folder, { recursive: true, force: true });
  } catch (e) {
    console.error(`The site is deleted, but its folder could not be removed: ${folder} (${(e as Error).message})`);
  }
  return answer;
}
