import { AsyncLocalStorage } from "node:async_hooks";
import { createElement, type ComponentType } from "react";
import { renderToString } from "react-dom/server";
import { html } from "../http/html";
import { pages, type PageName, type PropsOf } from "./registry";
import { THEME_COOKIE, isTheme, type Theme } from "./theme";

// A message page has no request at hand, so the theme travels beside the call.
const theme = new AsyncLocalStorage<Theme | null>();

/** The theme the person chose, when the cookie holds exactly one of the two. */
function chosenTheme(req: Request): Theme | null {
  const prefix = `${THEME_COOKIE}=`;
  const value = (req.headers.get("cookie") ?? "").split(";").map((c) => c.trim()).find((c) => c.startsWith(prefix))?.slice(prefix.length) ?? "";
  return isTheme(value) ? value : null;
}

export const withTheme = <T,>(req: Request, run: () => T): T => theme.run(chosenTheme(req), run);

/** A page as HTML, with the data the browser needs to draw it again. The props are all a person gets to see. */
export function render<N extends PageName>(status: number, name: N, props: PropsOf<N>): Response {
  const page = pages[name] as { view: ComponentType<object>; title: (props: object) => string };
  // No "<" at all, so that nothing in the data can end the block or start a comment in it.
  const data = JSON.stringify({ page: name, props }).replaceAll("<", "\\u003c");
  // Drawn from what the browser will read, so both sides start from the same values.
  const read = (JSON.parse(data) as { props: object }).props;
  const chosen = theme.getStore();
  const body = renderToString(createElement(page.view, read));
  const document = `<!doctype html>
<html lang="en"${chosen ? ` data-theme="${chosen}"` : ""}>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${html`${page.title(read)}`.text} · Microsite Portal</title>
<link rel="stylesheet" href="/assets/app.css">
</head>
<body>
<div id="root">${body}</div>
<script type="application/json" id="page-data">${data}</script>
<script type="module" src="/assets/app.js"></script>
</body>
</html>`;
  return new Response(document, { status, headers: { "content-type": "text/html; charset=utf-8" } });
}
