import { siteOrigin } from "../config";
import { ACTIVITY_COLUMNS, SITE_COLUMNS, SITE_TABLES, activityLabel, listVersions, maxUploadBytes, type Activity, type Site, type User, type Version } from "../db";
import { can } from "../rules/permissions";
import { siteState, versionState } from "../rules/state";
import { formatBytes } from "../rules/upload";
import type { App } from "../server";
import { html, type Html } from "./html";
import { options, page, problem, table, time } from "./layout";

type ListRow = Site & { changedAt: number; liveNumber: number | null };

const STATE_LABELS = { live: "Live", unpublished: "Not published", offline: "Offline" } as const;
const VERSION_LABELS = { live: "Live", earlier: "Earlier", draft: "Draft" } as const;
const stateBadge = (site: Site, liveNumber: number | null) => {
  const state = siteState(site);
  return html`<span class="badge ${state}">${STATE_LABELS[state]}${state === "live" && ` v${liveNumber}`}</span>`;
};
const address = (app: App, name: string) => {
  const origin = siteOrigin(app.config, name);
  return html`<a href="${origin}/" target="_blank" rel="noopener noreferrer">${new URL(origin).host}</a>`;
};

export function siteListView(app: App, user: User, query: URLSearchParams): Response {
  const q = query.get("q") ?? "";
  const state = Object.hasOwn(STATE_LABELS, query.get("state") ?? "") ? query.get("state")! : "";
  const sort = query.get("sort") === "name" ? "name" : "changed";
  const all = app.db
    .query<ListRow, []>(
      `SELECT ${SITE_COLUMNS},
         coalesce((SELECT max(at) FROM activity WHERE site_id = s.id), s.created_at) AS changedAt
       FROM ${SITE_TABLES}
       ORDER BY ${sort === "name" ? "s.name" : "changedAt DESC, s.id DESC"}`,
    )
    .all();
  const needle = q.trim().toLowerCase();
  const shown = all.filter(
    (s) => (!needle || `${s.name} ${s.title}`.toLowerCase().includes(needle)) && (!state || siteState(s) === state),
  );
  const newButton = can(user, "site.create") && html`<a class="button" href="/sites/new">New site</a>`;

  const list: Html = !all.length
    ? html`<p>No sites yet.</p>`
    : !shown.length
      ? html`<p>Nothing matches this filter.</p>`
      : table(
          ["Address", "Title", "State", "Last change"],
          shown.map(
            (s) => html`<tr><td>${address(app, s.name)}</td><td><a href="/sites/${s.id}">${s.title}</a></td>
<td>${stateBadge(s, s.liveNumber)}</td><td>${time(s.changedAt)}</td></tr>`,
          ),
        );

  return page(
    200,
    user,
    "Sites",
    html`<div class="toolbar">
<form method="get" action="/" class="filter">
  <input type="search" name="q" value="${q}" placeholder="Name or title" aria-label="Name or title">
  <select name="state" aria-label="State">${options([["", "Any state"], ...Object.entries(STATE_LABELS)], state)}</select>
  <select name="sort" aria-label="Order">${options([["changed", "Last change"], ["name", "Name"]], sort)}</select>
  <button>Filter</button>
</form>
${newButton}
</div>
${list}`,
  );
}

// A browser never sends a chosen file back, so a form that was refused asks for it again.
const fileField = (app: App, refused: boolean, error?: string) => html`<label>HTML file, up to ${formatBytes(maxUploadBytes(app.db))}
  <input type="file" name="file" accept=".html,.htm"></label>
${problem(error)}
${refused && html`<p class="hint">Choose the file again.</p>`}`;

export function newSiteView(
  status: number,
  app: App,
  user: User,
  typed: { title?: string; name?: string; errors?: { title?: string; name?: string; file?: string } } = {},
): Response {
  const errors = typed.errors ?? {};
  return page(
    status,
    user,
    "New site",
    html`<form method="post" action="/sites" enctype="multipart/form-data" class="stack">
  <label>Title <input name="title" value="${typed.title}"></label>
  ${problem(errors.title)}
  <label>Address name, optional <span class="affix"><input name="name" value="${typed.name}" autocapitalize="none" spellcheck="false">.${app.config.baseDomain}</span></label>
  ${problem(errors.name)}
  ${fileField(app, status === 422, errors.file)}
  <button>Create site</button>
</form>`,
  );
}

function versionRow(user: User, site: Site, v: Version): Html {
  const state = versionState(v, site.publishedVersionId);
  const act = `/sites/${site.id}/versions/${v.id}`;
  return html`<tr><td>v${v.number}</td><td class="wrap">${v.fileName}</td><td>${formatBytes(v.sizeBytes)}</td>
<td>${v.uploadedBy}</td><td>${time(v.createdAt)}</td><td><span class="badge ${state}">${VERSION_LABELS[state]}</span></td>
<td class="actions">
${can(user, "preview.create") && html`<form method="post" action="${act}/preview-link"><button>Preview link</button></form>`}
${state !== "live" && can(user, "version.publish") && html`<form method="post" action="${act}/publish"><button>${state === "earlier" ? "Restore" : "Publish"}</button></form>`}
</td></tr>`;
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
  const liveNumber = versions.find((v) => v.id === site.publishedVersionId)?.number ?? null;
  const offline = siteState(site) === "offline";
  const { preview } = extra;

  return page(
    status,
    user,
    site.title,
    html`<div class="toolbar">
<p>${address(app, site.name)} ${stateBadge(site, liveNumber)}</p>
<div class="actions">
${can(user, "site.offline") && html`<form method="post" action="/sites/${site.id}/${offline ? "online" : "offline"}"><button>${offline ? "Put online" : "Take offline"}</button></form>`}
${can(user, "site.delete") && html`<a class="button danger" href="/sites/${site.id}/delete">Delete</a>`}
</div>
</div>
${preview && html`<section class="notice">
<label>Preview link for v${preview.number}, valid until ${time(preview.expiresAt)}
<input readonly value="${preview.url}"></label>
<a class="button" href="${preview.url}" target="_blank" rel="noopener noreferrer">Open preview</a>
</section>`}
${problem(extra.fileError)}
<h2>Versions</h2>
${table(["Version", "File", "Size", "Uploaded by", "Uploaded", "State", ""], versions.map((v) => versionRow(user, site, v)))}
${can(user, "version.upload") && html`<h2>New version</h2>
<form method="post" action="/sites/${site.id}/versions" enctype="multipart/form-data" class="stack">
  ${fileField(app, extra.fileError !== undefined)}
  <button>Upload</button>
</form>`}
<h2>Recent activity</h2>
${table(
  ["Time", "Person", "Action", "Detail"],
  recent.map((a) => html`<tr><td>${time(a.at)}</td><td>${a.actorEmail}</td><td>${activityLabel(a.action)}</td><td>${a.detail}</td></tr>`),
)}`,
  );
}

export const deleteSiteView = (user: User, site: Site) =>
  page(
    200,
    user,
    `Delete ${site.title}?`,
    html`<p>This removes the site “${site.name}”, all its versions and their files. It cannot be undone.</p>
<div class="actions">
<form method="post" action="/sites/${site.id}/delete"><button class="danger">Delete site</button></form>
<a href="/sites/${site.id}">Cancel</a>
</div>`,
  );
