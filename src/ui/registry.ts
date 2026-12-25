import type { ComponentType } from "react";
import { Account } from "./pages/Account";
import { Activity } from "./pages/Activity";
import { Board } from "./pages/Board";
import { DeleteSite, deleteQuestion } from "./pages/DeleteSite";
import { Kit } from "./pages/Kit";
import { Login } from "./pages/Login";
import { Message } from "./pages/Message";
import { NewSite } from "./pages/NewSite";
import { Settings } from "./pages/Settings";
import { SitePage } from "./pages/Site";
import { Team } from "./pages/Team";

const page = <P extends object>(view: ComponentType<P>, title: (props: P) => string) => ({ view, title });

/** Every page: what draws it, on the server and again in the browser, and what its tab is called. */
export const pages = {
  login: page(Login, () => "Sign in"),
  board: page(Board, () => "Sites"),
  newSite: page(NewSite, () => "New site"),
  site: page(SitePage, (p) => p.site.title),
  deleteSite: page(DeleteSite, (p) => deleteQuestion(p.title)),
  team: page(Team, () => "Team"),
  settings: page(Settings, () => "Settings"),
  activity: page(Activity, () => "Activity"),
  account: page(Account, () => "Account"),
  message: page(Message, (p) => p.title),
  kit: page(Kit, () => "Kit"),
};

export type PageName = keyof typeof pages;
export type PropsOf<N extends PageName> = (typeof pages)[N] extends { view: ComponentType<infer P> } ? P : never;
