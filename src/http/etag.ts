/** Whether the request says that it already holds what carries this tag. */
export const holds = (req: Request, etag: string): boolean =>
  (req.headers.get("if-none-match") ?? "").split(",").some((t) => t.trim().replace(/^W\//, "") === etag);
