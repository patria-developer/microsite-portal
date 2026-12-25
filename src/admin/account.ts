import { findUser, findUserByEmail, logActivity, nowSeconds, write } from "../db";
import { SMALL_FORM_BYTES, readForm } from "../http/form";
import { checkPassword } from "../rules/account";
import { accountView, loginView } from "../views/account";
import { unreadableFormPage } from "../views/messages";
import { change, redirect, text, type Context } from "./context";
import { clearedCookie, createSession } from "./session";

export const stylesheet = ({ app }: Context) =>
  new Response(app.stylesheet, { headers: { "content-type": "text/css; charset=utf-8", "cache-control": "no-cache" } });

export const loginForm = ({ user }: Context) => (user ? redirect("/") : loginView(200));

export async function signIn({ app, req, address }: Context): Promise<Response> {
  const body = await readForm(req, SMALL_FORM_BYTES);
  if (!body.ok) return unreadableFormPage(null);
  const email = text(body.form, "email").trim();

  const attempt = app.signInLimit.take(address, nowSeconds());
  if (!attempt.ok) return loginView(429, email, attempt.message);
  const user = findUserByEmail(app.db, email);
  const right = await Bun.password.verify(text(body.form, "password"), user?.passwordHash ?? app.dummyHash);
  const cookie =
    user && right
      ? write(app.db, () => {
          // Removed or given a new password while the hash was computed.
          if (findUser(app.db, user.id)?.passwordHash !== user.passwordHash) return null;
          logActivity(app.db, { actor: user.email, action: "signed-in" });
          return createSession(app, user.id);
        })
      : null;
  if (!cookie) return loginView(401, email, "Wrong email or password.");
  attempt.giveBack();
  return redirect("/", { "set-cookie": cookie });
}

export function signOut({ app, sessionHash }: Context): Response {
  if (sessionHash) app.db.query("DELETE FROM sessions WHERE token_hash = ?").run(sessionHash);
  return redirect("/login", { "set-cookie": clearedCookie(app.config) });
}

export const accountPage = ({ url, user }: Context) => accountView(200, user!, undefined, url.searchParams.has("changed"));

export async function changePassword(ctx: Context): Promise<Response> {
  const { app, req, user, sessionHash, address } = ctx;
  const body = await readForm(req, SMALL_FORM_BYTES);
  if (!body.ok) return unreadableFormPage(user);
  const next = text(body.form, "new_password");

  const attempt = app.signInLimit.take(address, nowSeconds());
  if (!attempt.ok) return accountView(429, user!, attempt.message);
  if (!(await Bun.password.verify(text(body.form, "current_password"), user!.passwordHash))) {
    return accountView(422, user!, "The current password is not right.");
  }
  attempt.giveBack();
  const check = checkPassword(next);
  if (!check.ok) return accountView(422, user!, check.message);

  const hash = await Bun.password.hash(next);
  return change(ctx, (actor) => {
    // Given a new password while the hashes were computed.
    if (actor.passwordHash !== user!.passwordHash) return accountView(422, actor, "The current password is not right.");
    app.db.query("UPDATE users SET password_hash = ? WHERE id = ?").run(hash, actor.id);
    app.db.query("DELETE FROM sessions WHERE user_id = ? AND token_hash <> ?").run(actor.id, sessionHash);
    logActivity(app.db, { actor: actor.email, action: "password-changed", detail: actor.email });
    return redirect("/account?changed=1");
  });
}
