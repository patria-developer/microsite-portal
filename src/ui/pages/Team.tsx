import type { BarData } from "../kit/Bar";
import { WithSide } from "../kit/Beside";
import { Button } from "../kit/Button";
import { Check } from "../kit/Check";
import { Field } from "../kit/Field";
import { FilterText, Filters } from "../kit/Filters";
import { Form } from "../kit/Form";
import { Problem } from "../kit/Problem";
import { Page, Shell } from "../kit/Shell";
import { Long, Table } from "../kit/Table";
import { PERMISSION_WORDS } from "../../rules/permissions";
import { NOTHING_MATCHES } from "../words";

export type Person = { id: number; email: string; owner: boolean; canPrepare: boolean; canPublish: boolean };

export type TeamProps = {
  bar: BarData;
  q: string;
  people: Person[];
  noMembers: boolean;
  errors: string[];
  added: { email: string; canPrepare: boolean; canPublish: boolean };
};

function Row({ person }: { person: Person }) {
  if (person.owner) {
    return (
      <tr>
        <td>
          <b>
            <Long text={person.email} />
          </b>
        </td>
        <td>{PERMISSION_WORDS.owner}</td>
        <td />
      </tr>
    );
  }
  const form = `member-${person.id}`;
  return (
    <tr>
      <td>
        <Long text={person.email} />
      </td>
      <td>
        <div className="ticks">
          <Check label="Prepare" name="can_prepare" defaultChecked={person.canPrepare} form={form} />
          <Check label="Publish" name="can_publish" defaultChecked={person.canPublish} form={form} />
        </div>
      </td>
      <td>
        <div className="actions">
          <Form action={`/team/${person.id}`} id={form}>
            <Button small busy="Saving">
              Save
            </Button>
          </Form>
          <Form action={`/team/${person.id}/remove`}>
            <Button small kind="stop" busy="Deleting">
              Remove
            </Button>
          </Form>
        </div>
      </td>
    </tr>
  );
}

export function Team({ bar, q, people, noMembers, errors, added }: TeamProps) {
  const add = (
    <Form action="/team" className="form">
      <h2 className="t-part">Add a member</h2>
      <Field id="email" label="Email" type="email" name="email" defaultValue={added.email} autoComplete="off" />
      <Field id="password" label="First password" type="password" name="password" autoComplete="new-password" />
      <Check label={PERMISSION_WORDS.prepare} name="can_prepare" defaultChecked={added.canPrepare} />
      <Check label={PERMISSION_WORDS.publish} name="can_publish" defaultChecked={added.canPublish} />
      <Button kind="primary" busy="Saving">
        Add member
      </Button>
    </Form>
  );
  return (
    <Shell bar={bar} current="team">
      <Page title="Team">
        {errors.map((error) => (
          <Problem key={error} message={error} />
        ))}
        <WithSide side={add}>
          <div className="stack">
            <Filters action="/team">
              <FilterText label="Email" defaultValue={q} />
              <Button>Filter</Button>
            </Filters>
            {people.length ? (
              <Table headings={["Email", "Permissions", ""]}>
                {people.map((person) => (
                  <Row key={person.id} person={person} />
                ))}
              </Table>
            ) : (
              <p>{NOTHING_MATCHES}</p>
            )}
            {noMembers && <p>No members yet.</p>}
          </div>
        </WithSide>
      </Page>
    </Shell>
  );
}
