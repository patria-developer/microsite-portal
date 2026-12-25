export type SiteState = "live" | "unpublished" | "offline";
export type VersionState = "live" | "earlier" | "draft";

export function siteState(s: { status: "online" | "offline"; publishedVersionId: number | null }): SiteState {
  if (s.status === "offline") return "offline";
  return s.publishedVersionId === null ? "unpublished" : "live";
}

export function versionState(v: { id: number; publishedAt: number | null }, publishedVersionId: number | null): VersionState {
  if (v.id === publishedVersionId) return "live";
  return v.publishedAt === null ? "draft" : "earlier";
}

/** The number of the newest version when it was never live, so it waits to be published. An earlier one does not wait. */
export function waitingNumber(newest: { id: number; number: number; publishedAt: number | null }, publishedVersionId: number | null): number | null {
  return versionState(newest, publishedVersionId) === "draft" ? newest.number : null;
}
