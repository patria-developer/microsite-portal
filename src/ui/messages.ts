import type { User } from "../db";
import { refusalMessage, type Action } from "../rules/permissions";
import { barOf } from "./bar";
import { render } from "./render";

export const messagePage = (status: number, user: User | null, title: string, message: string): Response =>
  render(status, "message", { bar: user ? barOf(user) : null, title, message });

export const refusedPage = (user: User, action: Action) => messagePage(403, user, "Not allowed", refusalMessage(action));
export const notFoundPage = (user: User | null) => messagePage(404, user, "Not found", "This page does not exist.");
export const serverErrorPage = () => messagePage(500, null, "Error", "Something went wrong. Nothing was changed.");
export const unreadableFormPage = (user: User | null) =>
  messagePage(400, user, "Form not read", "The portal could not read this form. Go back and send it again.");
