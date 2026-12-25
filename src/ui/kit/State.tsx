import type { SiteState } from "../../rules/state";

const WORDS = { live: "Live", unpublished: "Not published yet", offline: "Offline" } as const;

/** The words of each state, for a filter's choices. */
export const STATE_CHOICES = Object.entries(WORDS) as [SiteState, string][];

/** A lamp and words. */
export function State({ state, liveNumber }: { state: SiteState; liveNumber: number | null }) {
  return (
    <div className="state" data-state={state === "unpublished" ? "draft" : state}>
      <span className="lamp" />
      {state === "live" ? `${WORDS.live}, version ${liveNumber}` : WORDS[state]}
    </div>
  );
}
