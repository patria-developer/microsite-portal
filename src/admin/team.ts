import { findUser, findUserByEmail, logActivity, nowSeconds, type User } from "../db";
import { SMALL_FORM_BYTES, readForm } from "../http/form";
import { checkEmail, checkPassword } from "../rules/account";
import { notFoundPage, unreadableFormPage } from "../views/messages";
import { teamView } from "../views/team";
import { change, redirect, text, type Context } from "./context";

export const teamList = ({ app, url, user }: Context) => teamView(200, app, user!, { q: url.searchParams.get("q") ?? "" });

const flags = (form: FormData) => ({ canPrepare: text(form, "can_prepare") === "1", canPublish: text(form, "can_publish") === "1" });
const describe = (email: string, p: { canPrepare: boolean; canPublish: boolean }) =>
  `${email}: ${[p.canPrepare && "prepare", p.canPublish && "publish"].filter(Boolean).join(", ") || "no permission"}`;

export async function addMember(ctx: Context): Promise<Response> {
  const { app, req, user } = ctx;
  const body = await readForm(req, SMALL_FORM_BYTES);
  if (!body.ok) return unreadableFormPage(user);
  const typed = text(body.form, "email");
  const email = checkEmail(typed);
  const password = text(body.form, "password");
  const check = checkPassword(password);
  const granted = flags(body.form);
  const hash = email.ok && check.ok ? await Bun.password.hash(password) : null;

  return change(ctx, (actor) => {
    const errors: string[] = [];
    if (!email.ok) errors.push(email.message);
    else if (findUserByEmail(app.db, email.email)) errors.push(`“${email.email}” is already on the team.`);
    if (!check.ok) errors.push(check.message);
    if (errors.length || !email.ok) return teamView(422, app, actor, { errors, added: { email: typed, ...granted } });

    app.db
      .query("INSERT INTO users (email, password_hash, role, can_prepare, can_publish, created_at) VALUES (?, ?, 'member', ?, ?, ?)")
      .run(email.email, hash, Number(granted.canPrepare), Number(granted.canPublish), nowSeconds());
    logActivity(app.db, { actor: actor.email, action: "member-added", detail: describe(email.email, granted) });
    return redirect("/team");
  });
}

/** Runs a change on a member; the owner cannot be changed or removed here. */
function onMember(ctx: Context, run: (member: User, actor: User) => void): Response {
  const { app, params } = ctx;
  return change(ctx, (actor) => {
    const member = findUser(app.db, params.uid!);
    if (!member) return notFoundPage(actor);
    if (member.role === "owner") return teamView(422, app, actor, { errors: ["The owner cannot be changed or removed here."] });
    run(member, actor);
    return redirect("/team");
  });
}

export async function changeMember(ctx: Context): Promise<Response> {
  const { app, req, user } = ctx;
  const body = await readForm(req, SMALL_FORM_BYTES);
  if (!body.ok) return unreadableFormPage(user);
  const granted = flags(body.form);
  return onMember(ctx, (member, actor) => {
    if (member.canPrepare === granted.canPrepare && member.canPublish === granted.canPublish) return;
    app.db
      .query("UPDATE users SET can_prepare = ?, can_publish = ? WHERE id = ?")
      .run(Number(granted.canPrepare), Number(granted.canPublish), member.id);
    logActivity(app.db, { actor: actor.email, action: "member-changed", detail: describe(member.email, granted) });
  });
}

export function removeMember(ctx: Context): Response {
  const { app } = ctx;
  return onMember(ctx, (member, actor) => {
    app.db.query("DELETE FROM users WHERE id = ?").run(member.id);
    logActivity(app.db, { actor: actor.email, action: "member-removed", detail: member.email });
  });
}
