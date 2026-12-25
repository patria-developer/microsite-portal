import { write, type User } from "../db";
import { can, type Action } from "../rules/permissions";
import type { App } from "../server";
import { refusedPage } from "../views/messages";
import { readSession } from "./session";

export type Context = {
  app: App;
  req: Request;
  url: URL;
  /** What the route table asks of the person. */
  action: Action | "public";
  /** The signed-in account, read again for this request. */
  user: User | null;
  sessionHash: string | null;
  /** The ids in the path, already checked. */
  params: Record<string, number>;
  /** The client address the sign-in count is kept under. */
  address: string;
};

export const redirect = (location: string, headers: Record<string, string> = {}): Response =>
  new Response(null, { status: 303, headers: { location, ...headers } });

/** A text field of a form; the first one when repeated, empty for a file or nothing. */
export function text(form: FormData, name: string): string {
  const value = form.get(name);
  return typeof value === "string" ? value : "";
}

/**
 * A signed-in person's change, in one transaction. The session and account are read again inside it:
 * either may have ended, or lost a permission, while the request body arrived.
 */
export function change(ctx: Context, run: (actor: User) => Response): Response {
  return write(ctx.app.db, () => {
    const actor = readSession(ctx.app, ctx.req)?.user;
    if (!actor) return redirect("/login");
    const action = ctx.action as Action;
    return can(actor, action) ? run(actor) : refusedPage(actor, action);
  });
}
