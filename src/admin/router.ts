import { adminOrigin } from "../config";
import { ID_PATTERN } from "../rules/ids";
import { can } from "../rules/permissions";
import type { App } from "../server";
import { withTheme } from "../ui/render";
import { messagePage, notFoundPage, refusedPage, serverErrorPage } from "../ui/messages";
import { redirect } from "./context";
import { routes, type Route } from "./routes";
import { readSession } from "./session";

const HEADERS = {
  "content-security-policy": "default-src 'self'; frame-ancestors 'none'; form-action 'self'; base-uri 'none'",
  // A site is "same site" to the browser and could otherwise load these pages.
  "cross-origin-resource-policy": "same-origin",
  "x-content-type-options": "nosniff",
  // Never no-referrer here: browsers would then send "Origin: null" with the portal's own forms.
  "referrer-policy": "same-origin",
};

const ID = new RegExp(`^${ID_PATTERN}$`);

function matchPath(pattern: string, path: string): Record<string, string> | null {
  const want = pattern.split("/");
  const got = path.split("/");
  if (want.length !== got.length) return null;
  const params: Record<string, string> = {};
  for (const [i, part] of want.entries()) {
    if (part.startsWith(":") && got[i]) params[part.slice(1)] = got[i];
    else if (part !== got[i]) return null;
  }
  return params;
}

async function dispatch(app: App, req: Request, url: URL, socketAddress: string): Promise<Response> {
  const method = req.method === "HEAD" ? "GET" : req.method;
  // A page on a sibling address can post with the cookie; only this check stops it.
  if (method !== "GET" && req.headers.get("origin") !== adminOrigin(app.config)) {
    return messagePage(403, null, "Refused", "This request did not come from the portal. Open the portal and try again.");
  }

  const matches: { route: Route; params: Record<string, string> }[] = [];
  for (const route of routes) {
    const params = matchPath(route.pattern, url.pathname);
    if (params) matches.push({ route, params });
  }
  const session = readSession(app, req);
  const user = session?.user ?? null;
  if (!matches.length) return notFoundPage(user);
  const match = matches.find((m) => m.route.method === method);
  if (!match) {
    const opened = method === "GET" && matches.some((m) => m.route.method === "POST");
    const why = opened ? "This address only receives a form from the portal." : "This address does not take this kind of request.";
    const response = messagePage(405, user, "Not allowed", why);
    response.headers.set("allow", [...new Set(matches.map((m) => m.route.method))].join(", "));
    return response;
  }

  const { action, handler } = match.route;
  if (action !== "public") {
    if (!user) return redirect("/login");
    if (!can(user, action)) return refusedPage(user, action);
  }

  const params: Record<string, number> = {};
  for (const [name, value] of Object.entries(match.params)) {
    if (!ID.test(value)) return notFoundPage(user);
    params[name] = Number(value);
  }
  // The proxy appends the real address; anything before it came from the client.
  const address = req.headers.get("x-forwarded-for")?.split(",").at(-1)?.trim() || socketAddress;
  return handler({ app, req, url, action, user, sessionHash: session?.sessionHash ?? null, params, address });
}

export const handleAdmin = (app: App, req: Request, url: URL, socketAddress: string): Promise<Response> =>
  withTheme(req, () => answer(app, req, url, socketAddress));

async function answer(app: App, req: Request, url: URL, socketAddress: string): Promise<Response> {
  let response: Response;
  try {
    response = await dispatch(app, req, url, socketAddress);
  } catch (e) {
    console.error(e);
    response = serverErrorPage();
  }
  for (const [name, value] of Object.entries(HEADERS)) response.headers.set(name, value);
  if (!response.headers.has("cache-control")) response.headers.set("cache-control", "no-store");
  return response;
}
