import { maxUploadBytes, type User } from "../db";
import { HARD_MAX_UPLOAD_BYTES, MB } from "../rules/upload";
import type { App } from "../server";
import { html } from "./html";
import { page, problem } from "./layout";

export const settingsView = (status: number, app: App, user: User, extra: { typed?: string; error?: string } = {}) =>
  page(
    status,
    user,
    "Settings",
    html`${problem(extra.error)}
<form method="post" action="/settings" class="stack">
  <label>Upload size limit in MB, 1 to ${HARD_MAX_UPLOAD_BYTES / MB}
  <input name="max_upload_mb" inputmode="numeric" value="${extra.typed ?? maxUploadBytes(app.db) / MB}"></label>
  <button>Save</button>
</form>`,
  );
