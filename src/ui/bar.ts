import type { User } from "../db";
import { can } from "../rules/permissions";
import type { BarData } from "./kit/Bar";

/** Built field by field: a user carries the password hash, a page must not. */
export const barOf = (user: User): BarData => ({ email: user.email, team: can(user, "team.manage"), settings: can(user, "settings.manage") });
