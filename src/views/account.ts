import type { User } from "../db";
import { html } from "./html";
import { page, problem } from "./layout";

export const loginView = (status: number, email = "", error?: string) =>
  page(
    status,
    null,
    "Sign in",
    html`${problem(error)}
<form method="post" action="/login" class="stack">
  <label>Email <input type="email" name="email" value="${email}" autocomplete="username" required></label>
  <label>Password <input type="password" name="password" autocomplete="current-password" required></label>
  <button>Sign in</button>
</form>`,
  );

export const accountView = (status: number, user: User, error?: string, changed = false) =>
  page(
    status,
    user,
    "Account",
    html`<p>${user.email}</p>
<h2>Change password</h2>
${changed && html`<p class="notice" role="status">Your password was changed.</p>`}
${problem(error)}
<form method="post" action="/account/password" class="stack">
  <label>Current password <input type="password" name="current_password" autocomplete="current-password" required></label>
  <label>New password <input type="password" name="new_password" autocomplete="new-password" required></label>
  <button>Change password</button>
</form>`,
  );
