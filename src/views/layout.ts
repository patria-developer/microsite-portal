import type { User } from "../db";
import { can } from "../rules/permissions";
import { html, type Html } from "./html";

export function page(status: number, user: User | null, title: string, content: Html): Response {
  const nav =
    user &&
    html`<nav>
  <a href="/">Sites</a>
  ${can(user, "team.manage") && html`<a href="/team">Team</a>`}
  ${can(user, "settings.manage") && html`<a href="/settings">Settings</a>`}
  <a href="/activity">Activity</a>
  <a href="/account">Account</a>
  <form method="post" action="/logout"><button class="link">Sign out</button></form>
</nav>`;
  const document = html`<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title} · Microsite Portal</title>
<link rel="stylesheet" href="/assets/app.css">
</head>
<body>
<header><strong>Microsite Portal</strong>${nav}</header>
<main>
<h1>${title}</h1>
${content}
</main>
<footer>Microsite Portal</footer>
</body>
</html>`;
  return new Response(document.text, { status, headers: { "content-type": "text/html; charset=utf-8" } });
}

/** UTC, and it says so. */
export function time(seconds: number): Html {
  const date = new Date(seconds * 1000);
  // A stored time that is not a number must not take the whole page down.
  if (Number.isNaN(date.getTime())) return html`unknown`;
  const iso = date.toISOString();
  return html`<time datetime="${iso}">${iso.slice(0, 10)} ${iso.slice(11, 16)} UTC</time>`;
}

export const problem = (message: string | undefined) => message && html`<p class="error" role="alert">${message}</p>`;

export const table = (headings: string[], rows: Html[]) =>
  html`<div class="scroll"><table><thead><tr>${headings.map((h) => html`<th>${h}</th>`)}</tr></thead><tbody>${rows}</tbody></table></div>`;

export const options = (choices: readonly (readonly [string, string])[], selected: string) =>
  choices.map(([value, label]) => html`<option value="${value}"${value === selected && html` selected`}>${label}</option>`);
