import type { User } from "../db";
import type { App } from "../server";

export type Context = {
  app: App;
  req: Request;
  url: URL;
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
