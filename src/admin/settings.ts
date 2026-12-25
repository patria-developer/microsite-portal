import { logActivity, maxUploadBytes } from "../db";
import { SMALL_FORM_BYTES, readForm } from "../http/form";
import { formatBytes, parseLimitMb } from "../rules/upload";
import { unreadableFormPage } from "../views/messages";
import { settingsView } from "../views/settings";
import { change, redirect, text, type Context } from "./context";

export const settings = ({ app, user }: Context) => settingsView(200, app, user!);

export async function changeLimit(ctx: Context): Promise<Response> {
  const { app, req, user } = ctx;
  const body = await readForm(req, SMALL_FORM_BYTES);
  if (!body.ok) return unreadableFormPage(user);
  const typed = text(body.form, "max_upload_mb");
  const limit = parseLimitMb(typed);
  if (!limit.ok) return settingsView(422, app, user!, { typed, error: limit.message });

  return change(ctx, (actor) => {
    if (maxUploadBytes(app.db) === limit.bytes) return redirect("/settings");
    app.db
      .query("INSERT INTO settings (key, value) VALUES ('max_upload_bytes', ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value")
      .run(String(limit.bytes));
    logActivity(app.db, { actor: actor.email, action: "limit-changed", detail: formatBytes(limit.bytes) });
    return redirect("/settings");
  });
}
