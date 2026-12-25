import type { Action } from "../rules/permissions";
import { accountPage, changePassword, loginForm, signIn, signOut } from "./account";
import { activityList, kit } from "./activity";
import { assetHandlers } from "./assets";
import type { Context } from "./context";
import { changeLimit, settings } from "./settings";
import * as sites from "./sites";
import * as team from "./team";

export type Route = {
  method: "GET" | "POST";
  pattern: string;
  action: Action | "public";
  handler: (ctx: Context) => Response | Promise<Response>;
};

const get = (pattern: string, action: Route["action"], handler: Route["handler"]): Route => ({ method: "GET", pattern, action, handler });
const post = (pattern: string, action: Route["action"], handler: Route["handler"]): Route => ({ method: "POST", pattern, action, handler });

/** Every admin entry point. The first pattern that fits wins, so fixed paths come before ids. */
export const routes: Route[] = [
  ...assetHandlers.map((asset) => get(asset.pattern, "public", asset.handler)),
  get("/login", "public", loginForm),
  post("/login", "public", signIn),
  post("/logout", "public", signOut),
  get("/", "site.view", sites.siteList),
  get("/sites/new", "site.create", sites.newSite),
  post("/sites", "site.create", sites.createSite),
  get("/sites/:id", "site.view", sites.showSite),
  post("/sites/:id/versions", "version.upload", sites.uploadVersion),
  post("/sites/:id/versions/:vid/preview-link", "preview.create", sites.createPreviewLink),
  post("/sites/:id/versions/:vid/publish", "version.publish", sites.publishVersion),
  post("/sites/:id/offline", "site.offline", sites.takeOffline),
  post("/sites/:id/online", "site.offline", sites.putOnline),
  get("/sites/:id/delete", "site.delete", sites.confirmDelete),
  post("/sites/:id/delete", "site.delete", sites.deleteSite),
  get("/team", "team.manage", team.teamList),
  post("/team", "team.manage", team.addMember),
  post("/team/:uid", "team.manage", team.changeMember),
  post("/team/:uid/remove", "team.manage", team.removeMember),
  get("/settings", "settings.manage", settings),
  post("/settings", "settings.manage", changeLimit),
  get("/activity", "activity.view", activityList),
  get("/kit", "activity.view", kit),
  get("/account", "account.password", accountPage),
  post("/account/password", "account.password", changePassword),
];
