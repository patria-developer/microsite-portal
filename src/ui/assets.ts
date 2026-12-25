import { createHash } from "node:crypto";

export type Asset = { bytes: Uint8Array<ArrayBuffer>; type: string; cache: string; etag: string };
export const ASSET_NAMES = ["app.js", "app.css", "archivo-latin.woff2", "archivo-latin-ext.woff2"] as const;
export type AssetName = (typeof ASSET_NAMES)[number];
/** The files of the pages, held in memory under fixed names. A request never names a file on disk. */
export type Assets = (name: AssetName) => Promise<Asset>;

const asset = (bytes: Uint8Array<ArrayBuffer>, type: string, cache: string): Asset => ({
  bytes,
  type,
  cache,
  etag: `"${createHash("sha256").update(bytes).digest("base64url")}"`,
});

/** The browser asks before each use; an unchanged file costs an empty 304. */
const ASK_FIRST = "no-cache";

/**
 * The stylesheet. A browser uses the copy it holds at once and asks for a newer one beside it, for up to
 * 7 days, so that it is there when the next page is first drawn: without that a page cannot move into the
 * next. An old stylesheet on a new page only looks off for one load. In development it asks first.
 *
 * The first 10 seconds are not for speed. With none, Chromium began to ask first again after about a
 * minute of browsing, and the movement was dropped with an error.
 *
 * The script is never used this way: an old script on a new page can leave the page blank.
 */
const stylesheetCache = (development: boolean) => (development ? ASK_FIRST : "max-age=10, stale-while-revalidate=604800");

/**
 * Lets the named plate and row move from one page to the next. Only where the stylesheet is used at once:
 * a browser that has to ask for it first drops the movement and reports an error. So production only.
 */
const MOVEMENT = "@media (prefers-reduced-motion: no-preference) { @view-transition { navigation: auto; } }\n";

async function stylesheet(development: boolean): Promise<Asset> {
  const rules = await Bun.file(`${import.meta.dir}/kit/kit.css`).text();
  const all = new TextEncoder().encode(development ? rules : rules + MOVEMENT);
  return asset(all, "text/css; charset=utf-8", stylesheetCache(development));
}

async function script(development: boolean): Promise<Asset> {
  const mode = development ? "development" : "production";
  try {
    const built = await Bun.build({
      entrypoints: [`${import.meta.dir}/client.tsx`],
      target: "browser",
      minify: !development,
      define: { "process.env.NODE_ENV": JSON.stringify(mode) },
      jsx: { runtime: "automatic", development },
    });
    return asset(new Uint8Array(await built.outputs[0]!.arrayBuffer()), "text/javascript; charset=utf-8", ASK_FIRST);
  } catch (e) {
    // The reason is only in the list, and the start prints the message alone.
    const reasons = e instanceof AggregateError ? e.errors.map(String) : [(e as Error).message];
    throw new Error(["The script of the pages could not be built:", ...reasons].join("\n"));
  }
}

const file = async (path: string) => new Uint8Array(await Bun.file(path).arrayBuffer());

// A browser keeps a font for 7 days, so a changed font needs a new name.
const font = async (name: string) =>
  asset(await file(Bun.resolveSync(`@fontsource-variable/archivo/files/${name}-wdth-normal.woff2`, import.meta.dir)), "font/woff2", "max-age=604800");

const make: Record<AssetName, (development: boolean) => Promise<Asset>> = {
  "app.js": script,
  "app.css": stylesheet,
  "archivo-latin.woff2": () => font("archivo-latin"),
  "archivo-latin-ext.woff2": () => font("archivo-latin-ext"),
};

let kept: Promise<Map<AssetName, Asset>> | undefined;

const makeAll = async (development: boolean) =>
  new Map(await Promise.all(ASSET_NAMES.map(async (name) => [name, await make[name](development)] as const)));

/**
 * Builds everything once per process, so a failure stops the start. In development each request builds
 * anew, so that a change to the script or the stylesheet shows on the next reload.
 */
export async function loadAssets(development: boolean): Promise<Assets> {
  kept ??= makeAll(development);
  const built = await kept;
  return development ? (name) => make[name](true) : async (name) => built.get(name)!;
}
