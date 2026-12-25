import type { ReactNode } from "react";
import { Plate } from "./Plate";
import { State } from "./State";
import { Time, type Stamp } from "./Time";
import type { SiteState } from "../../rules/state";

export type BoardSite = {
  id: number;
  name: string;
  title: string;
  state: SiteState;
  liveNumber: number | null;
  /** The newest version, when it has never been live. */
  waiting: number | null;
  changedAt: Stamp;
  changedBy: string | null;
};

/** Every site, one row each. */
export function BoardRows({ children }: { children: ReactNode }) {
  return <ul className="board">{children}</ul>;
}

export function BoardRow({ site, domain }: { site: BoardSite; domain: string }) {
  return (
    <li className="site">
      <Plate name={site.name} domain={domain} state={site.state} href={`/sites/${site.id}`} />
      <div className="site-title">{site.title}</div>
      <State state={site.state} liveNumber={site.liveNumber} />
      <div className="site-wait">
        {site.waiting !== null && (
          <>
            <b>{`v${site.waiting}`}</b>
            {" waits to be published"}
          </>
        )}
      </div>
      <div className="quiet t-small">
        {"Changed "}
        <Time at={site.changedAt} />
        {site.changedBy && ` by ${site.changedBy}`}
      </div>
    </li>
  );
}

/** A board with no sites yet: the sign that the first one will have. */
export function EmptyBoard({ children }: { children: ReactNode }) {
  return <div className="stack empty">{children}</div>;
}
