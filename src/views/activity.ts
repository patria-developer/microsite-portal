import { ACTIVITY_COLUMNS, ACTIVITY_LABELS, activityLabel, isActivityAction, type Activity, type User } from "../db";
import type { App } from "../server";
import { html } from "./html";
import { options, page, table, time } from "./layout";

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
  const filtered = q.trim() || action;

  // Past the last page of a log that has entries.
  const pastEnd = number > 1 && app.db.query("SELECT 1 FROM activity LIMIT 1").get() !== null;

  return page(
    200,
    user,
    "Activity",
    html`<form method="get" action="/activity" class="filter">
  <input type="search" name="q" value="${q}" placeholder="Person, site or detail" aria-label="Person, site or detail">
  <select name="action" aria-label="Action">${options([["", "Any action"], ...Object.entries(ACTIVITY_LABELS)], action)}</select>
  <button>Filter</button>
</form>
${rows.length
  ? table(
      ["Time", "Person", "Action", "Site", "Detail"],
      rows.slice(0, PAGE_SIZE).map(
        (a) => html`<tr><td>${time(a.at)}</td><td>${a.actorEmail}</td><td>${activityLabel(a.action)}</td><td>${a.siteName}</td><td class="wrap">${a.detail}</td></tr>`,
      ),
    )
  : html`<p>${filtered ? "Nothing matches this filter." : pastEnd ? "No more activity." : "No activity yet."}</p>`}
<nav class="pages">${number > 1 && html`<a href="${link(number - 1)}">Newer</a>`} ${rows.length > PAGE_SIZE && html`<a href="${link(number + 1)}">Older</a>`}</nav>`,
  );
}
