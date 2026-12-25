import { Fragment } from "react";
import type { BarData } from "../kit/Bar";
import { Button } from "../kit/Button";
import { FilterSelect, FilterText, Filters } from "../kit/Filters";
import { Page, Shell } from "../kit/Shell";
import { GroupRow, Long, Table } from "../kit/Table";
import { Time, useNow, type Stamp } from "../kit/Time";

export type ActivityRow = { at: Stamp; who: string; what: string; site: string | null; detail: string };

export type ActivityProps = {
  bar: BarData;
  q: string;
  action: string;
  /** Each stored code with its words. */
  actions: [string, string][];
  rows: ActivityRow[];
  empty: string;
  newer: string | null;
  older: string | null;
};

const dayOf = (at: Stamp, local: boolean) => {
  if (at === null) return "unknown";
  const date = new Date(at * 1000);
  return local ? date.toLocaleDateString("en-GB", { dateStyle: "long" }) : date.toISOString().slice(0, 10);
};

export function Activity({ bar, q, action, actions, rows, empty, newer, older }: ActivityProps) {
  // UTC days from the server, the reader's days once script runs.
  const local = useNow() !== null;
  return (
    <Shell bar={bar} current="activity">
      <Page title="Activity">
        <Filters action="/activity">
          <FilterText label="Person, site or detail" defaultValue={q} />
          <FilterSelect label="Action" name="action" defaultValue={action} choices={[["", "Any action"], ...actions]} />
          <Button>Filter</Button>
        </Filters>
        {rows.length ? (
          <Table headings={["Time", "Person", "Action", "Site", "Detail"]}>
            {rows.map((row, i) => {
              const day = dayOf(row.at, local);
              return (
                <Fragment key={i}>
                  {(i === 0 || day !== dayOf(rows[i - 1]!.at, local)) && <GroupRow columns={5} label={day} />}
                  <tr>
                    <td>
                      <Time at={row.at} />
                    </td>
                    <td>
                      <Long text={row.who} />
                    </td>
                    <td>{row.what}</td>
                    <td>
                      <Long text={row.site} />
                    </td>
                    <td>
                      <Long text={row.detail} />
                    </td>
                  </tr>
                </Fragment>
              );
            })}
          </Table>
        ) : (
          <p>{empty}</p>
        )}
        {(newer || older) && (
          <nav className="actions">
            {newer && <a href={newer}>Newer</a>}
            {older && <a href={older}>Older</a>}
          </nav>
        )}
      </Page>
    </Shell>
  );
}
