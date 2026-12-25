import { listUsers, type User } from "../db";
import type { App } from "../server";
import { html, type Html } from "./html";
import { page, problem, table } from "./layout";

const checkbox = (name: string, label: string, checked: boolean, form?: string) =>
  html`<label class="check"><input type="checkbox" name="${name}" value="1"${checked && html` checked`}${form && html` form="${form}"`}> ${label}</label>`;

function row(u: User): Html {
  if (u.role === "owner") return html`<tr><td>${u.email}</td><td>Owner, all permissions</td><td></td></tr>`;
  const form = `member-${u.id}`;
  return html`<tr><td>${u.email}</td>
<td>${checkbox("can_prepare", "Prepare", u.canPrepare, form)} ${checkbox("can_publish", "Publish", u.canPublish, form)}</td>
<td class="actions">
<form method="post" action="/team/${u.id}" id="${form}"><button>Save</button></form>
<form method="post" action="/team/${u.id}/remove"><button class="danger">Remove</button></form>
</td></tr>`;
}

export function teamView(
  status: number,
  app: App,
  user: User,
  extra: { q?: string; errors?: string[]; added?: { email: string; canPrepare: boolean; canPublish: boolean } } = {},
): Response {
  const q = extra.q ?? "";
  const users = listUsers(app.db);
  const needle = q.trim().toLowerCase();
  const shown = users.filter((u) => u.email.toLowerCase().includes(needle));

  return page(
    status,
    user,
    "Team",
    html`${(extra.errors ?? []).map(problem)}
<form method="get" action="/team" class="filter">
  <input type="search" name="q" value="${q}" placeholder="Email" aria-label="Email">
  <button>Filter</button>
</form>
${shown.length ? table(["Email", "Permissions", ""], shown.map(row)) : html`<p>Nothing matches this filter.</p>`}
${users.every((u) => u.role === "owner") && html`<p>No members yet.</p>`}
<h2>Add a member</h2>
<form method="post" action="/team" class="stack">
  <label>Email <input type="email" name="email" value="${extra.added?.email}" autocomplete="off"></label>
  <label>First password <input type="password" name="password" autocomplete="new-password"></label>
  ${checkbox("can_prepare", "Prepare: upload and preview", extra.added?.canPrepare ?? false)}
  ${checkbox("can_publish", "Publish: preview, publish and restore", extra.added?.canPublish ?? false)}
  <button>Add member</button>
</form>`,
  );
}
