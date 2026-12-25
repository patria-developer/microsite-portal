import { holds } from "../http/etag";
import { ASSET_NAMES } from "../ui/assets";
import type { Context } from "./context";

/** One handler for each fixed name. */
export const assetHandlers = ASSET_NAMES.map((name) => ({
  pattern: `/assets/${name}`,
  async handler({ app, req }: Context): Promise<Response> {
    const found = await app.assets(name);
    const headers = { "content-type": found.type, "cache-control": found.cache, etag: found.etag, "x-content-type-options": "nosniff" };
    return holds(req, found.etag) ? new Response(null, { status: 304, headers }) : new Response(found.bytes, { headers });
  },
}));
