import { useEffect, useRef, useState } from "react";
import { shownSites, siteOrder, type SiteFilter, type SiteOrder } from "../../rules/siteFilter";
import type { BarData } from "../kit/Bar";
import { Button, ButtonLink } from "../kit/Button";
import { FilterSelect, FilterText, Filters } from "../kit/Filters";
import { Plate } from "../kit/Plate";
import { Page, Shell } from "../kit/Shell";
import { BoardRow, BoardRows, EmptyBoard, type BoardSite } from "../kit/BoardRow";
import { STATE_CHOICES } from "../kit/State";
import { NOTHING_MATCHES } from "../words";

export type BoardProps = { bar: BarData; domain: string; sites: BoardSite[]; q: string; state: SiteFilter["state"]; sort: SiteOrder; canCreate: boolean };

const counts = (sites: BoardSite[]) => {
  if (!sites.length) return "No sites yet.";
  const live = sites.filter((s) => s.state === "live").length;
  return `${sites.length} ${sites.length === 1 ? "site" : "sites"}, ${live} live`;
};

export function Board({ bar, domain, sites, q, state, sort, canCreate }: BoardProps) {
  const [filter, setFilter] = useState<SiteFilter>({ q, state, sort });
  const form = useRef<HTMLFormElement>(null);
  const shown = shownSites(sites, filter);

  const read = () => {
    const fields = new FormData(form.current!);
    const next = {
      q: String(fields.get("q")),
      state: String(fields.get("state")) as SiteFilter["state"],
      sort: siteOrder(String(fields.get("sort"))),
    };
    setFilter(next);
    return fields;
  };
  // What was typed or restored before the script arrived.
  useEffect(() => void read(), []);
  const change = () => {
    const fields = read();
    // So that Back and reload show the same rows.
    history.replaceState(null, "", `/?${new URLSearchParams(fields as unknown as Record<string, string>)}`);
  };

  const create = canCreate && (
    <ButtonLink kind="primary" href="/sites/new">
      New site
    </ButtonLink>
  );

  return (
    <Shell bar={bar} current="sites">
      <Page title="Sites" line={counts(sites)} action={sites.length > 0 && create}>
        <Filters action="/" ref={form} onChange={change}>
          <FilterText label="Name or title" defaultValue={q} />
          <FilterSelect label="State" name="state" defaultValue={state} choices={[["", "Any state"], ...STATE_CHOICES]} />
          <FilterSelect label="Order" name="sort" defaultValue={sort} choices={[["changed", "Last change"], ["name", "Name"]]} />
          <Button>Filter</Button>
        </Filters>
        {!sites.length ? (
          <EmptyBoard>
            <Plate name="your-first-site" domain={domain} state="unpublished" />
            {create}
          </EmptyBoard>
        ) : !shown.length ? (
          <p>{NOTHING_MATCHES}</p>
        ) : (
          <BoardRows>
            {shown.map((site) => (
              <BoardRow key={site.id} site={site} domain={domain} />
            ))}
          </BoardRows>
        )}
      </Page>
    </Shell>
  );
}
