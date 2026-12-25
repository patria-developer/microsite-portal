import type { App } from "../server";
import { findSiteByName, findVersion, nowSeconds, versionPath, type Version } from "../db";
import { readPreviewToken } from "../rules/previewLink";
import { siteState } from "../rules/state";
import { html } from "../views/html";

const PREVIEW_PREFIX = "/__preview/";
export const NOSNIFF = { "x-content-type-options": "nosniff" };
const PREVIEW_HEADERS = { "cache-control": "no-store", "x-robots-tag": "noindex", "referrer-policy": "no-referrer" };

function notFound(message: string): Response {
  const page = html`<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Not found</title></head>
<body><p>${message}</p></body></html>`;
  return new Response(page.text, {
    status: 404,
    headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", ...NOSNIFF },
  });
}
const noSite = () => notFound("There is no site at this address.");
const badLink = () => notFound("This preview link is not valid or has expired. Ask your team for a new one.");

async function storedFile(app: App, version: Version) {
  const path = versionPath(app.config.dataDir, version.siteId, version.id);
  const file = Bun.file(path);
  if (await file.exists()) return file;
  console.error(`Version file is missing: ${path}`);
  return null;
}

const htmlHeaders = <T extends Record<string, string>>(extra: T) => ({ "content-type": "text/html; charset=utf-8", ...NOSNIFF, ...extra });

async function preview(app: App, name: string, token: string): Promise<Response> {
  const versionId = readPreviewToken(app.previewKey, token, nowSeconds());
  const site = versionId === null ? null : findSiteByName(app.db, name);
  const version = site && findVersion(app.db, site.id, versionId!);
  const file = version && (await storedFile(app, version));
  return file ? new Response(file, { headers: htmlHeaders(PREVIEW_HEADERS) }) : badLink();
}

async function published(app: App, req: Request, name: string): Promise<Response> {
  const site = findSiteByName(app.db, name);
  if (!site || siteState(site) !== "live") return noSite();
  const version = findVersion(app.db, site.id, site.publishedVersionId!);
  const file = version && (await storedFile(app, version));
  if (!file) return noSite();
  const headers = htmlHeaders({ "cache-control": "no-cache", etag: `"${version.sha256}"` });
  const known = (req.headers.get("if-none-match") ?? "").split(",").map((t) => t.trim().replace(/^W\//, ""));
  return known.includes(headers.etag) ? new Response(null, { status: 304, headers }) : new Response(file, { headers });
}

export async function serveSite(app: App, req: Request, url: URL, name: string): Promise<Response> {
  if (req.method !== "GET" && req.method !== "HEAD") {
    return new Response("Method not allowed", { status: 405, headers: { allow: "GET, HEAD", ...NOSNIFF } });
  }
  if (url.pathname.startsWith(PREVIEW_PREFIX)) return preview(app, name, url.pathname.slice(PREVIEW_PREFIX.length));
  if (url.pathname === "/" || url.pathname === "/index.html") return published(app, req, name);
  return noSite();
}
