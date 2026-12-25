import type { SiteState } from "./state";

export type SiteOrder = "changed" | "name";
export type SiteFilter = { q: string; state: SiteState | ""; sort: SiteOrder };

/** Anything but a known order is the usual one. */
export const siteOrder = (value: string | null): SiteOrder => (value === "name" ? "name" : "changed");

type Listed = { id: number; name: string; title: string; state: SiteState; changedAt: number | null };

// A stored time that is not a number counts as the newest, so that it is seen.
const time = (s: Listed) => s.changedAt ?? Infinity;
const ORDERS: Record<SiteOrder, (a: Listed, b: Listed) => number> = {
  name: (a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0),
  changed: (a, b) => (time(a) === time(b) ? b.id - a.id : time(b) - time(a)),
};

/**
 * Which sites the board shows, in which order: the text in the name or title, in any case, the state when
 * one is chosen, and by name or with the last changed first.
 */
export function shownSites<T extends Listed>(sites: T[], { q, state, sort }: SiteFilter): T[] {
  const needle = q.trim().toLowerCase();
  return sites
    .filter((s) => (!needle || `${s.name} ${s.title}`.toLowerCase().includes(needle)) && (!state || s.state === state))
    .sort(ORDERS[sort]);
}
