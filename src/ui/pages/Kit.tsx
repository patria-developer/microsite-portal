import { checkPassword } from "../../rules/account";
import { checkSubdomainName } from "../../rules/subdomain";
import { checkTitle } from "../../rules/title";
import { DEFAULT_MAX_UPLOAD_BYTES, ONE_FILE_MESSAGE, checkChosenFile, tooLargeMessage } from "../../rules/upload";
import { PERMISSION_WORDS } from "../../rules/permissions";
import type { BarData } from "../kit/Bar";
import { BoardRow, BoardRows, EmptyBoard } from "../kit/BoardRow";
import { Button, ButtonLink } from "../kit/Button";
import { Check } from "../kit/Check";
import { Door } from "../kit/Door";
import { Field } from "../kit/Field";
import { FilterSelect, FilterText, Filters } from "../kit/Filters";
import { Form } from "../kit/Form";
import { Log } from "../kit/Log";
import { CopyText, Notice } from "../kit/Notice";
import { HeroPlate, Plate } from "../kit/Plate";
import { Problem } from "../kit/Problem";
import { Page, Shell } from "../kit/Shell";
import { Part } from "../kit/SiteLayout";
import { Slot } from "../kit/Slot";
import { State, STATE_CHOICES } from "../kit/State";
import { GroupRow, Table } from "../kit/Table";
import { Time } from "../kit/Time";
import { VersionRow, Versions } from "../kit/VersionRow";
import { PASSWORD_CHANGED } from "../words";

export type KitProps = { bar: BarData };

// Everything below is made up. Every form posts to this address, which takes no post.
const HERE = "/kit";
const DOMAIN = ".example.com";
const THEN = 1_790_000_000;
const PERSON = "someone@example.com";
const STATES = [
  { name: "festival", state: "live", liveNumber: 2 },
  { name: "a-much-longer-address-name", state: "unpublished", liveNumber: null },
  { name: "portfolio-with-a-name-that-is-long-enough-to-wrap", state: "offline", liveNumber: null },
] as const;
const refusal = (check: { ok: true } | { ok: false; message: string }) => (check.ok ? undefined : check.message);
const nobody = () => false;

export function Kit({ bar }: KitProps) {
  return (
    <Shell bar={bar}>
      <Page title="Kit" line="Every part, with made-up data.">
        <Part title="Buttons">
          <Form action={HERE} className="actions">
            <Button kind="primary">Primary</Button>
            <Button>Plain</Button>
            <Button kind="stop">Stop</Button>
            <Button small>Small</Button>
            <Button kind="primary" busy="Uploading" held>
              Upload
            </Button>
            <ButtonLink href={HERE}>Link</ButtonLink>
          </Form>
        </Part>
        <Part title="Plates and states">
          {STATES.map((s) => (
            <div className="stack" key={s.name}>
              <Plate name={s.name} domain={DOMAIN} state={s.state} />
              <State state={s.state} liveNumber={s.liveNumber} />
            </div>
          ))}
          {STATES.map((s) => (
            <HeroPlate key={s.name} name={s.name} domain={DOMAIN} state={s.state}>
              <State state={s.state} liveNumber={s.liveNumber} />
              <Form action={HERE} className="actions">
                <Button kind="solid">Solid</Button>
                <Button>Plain</Button>
              </Form>
            </HeroPlate>
          ))}
        </Part>
        <Part title="Side list">
          <div className="side">
            <Plate name="festival" domain={DOMAIN} state="live" href={HERE} current />
            <Plate name="menu" domain={DOMAIN} state="unpublished" href={HERE} />
          </div>
        </Part>
        <Part title="Sign in">
          <Door name="portal" domain={DOMAIN} sample>
            <Form action={HERE} className="form">
              <p className="t-page">Sign in</p>
              <Field id="kit-email" label="Email" type="email" name="email" />
              <Button kind="primary">Sign in</Button>
            </Form>
          </Door>
        </Part>
        <Part title="Board">
          <BoardRows>
            <BoardRow domain={DOMAIN} site={{ id: 0, name: "menu", title: "مهرجان 春の祭り", state: "unpublished", liveNumber: null, waiting: 1, changedAt: THEN, changedBy: PERSON }} />
          </BoardRows>
          <EmptyBoard>
            <Plate name="your-first-site" domain={DOMAIN} state="unpublished" />
          </EmptyBoard>
        </Part>
        <Part title="Fields">
          <Form action={HERE} className="form">
            <Field id="kit-plain" label="Title" name="title" hint="A hint." />
            <Field id="kit-title" label="Title" name="refused-title" problem={refusal(checkTitle(""))} />
            <Field id="kit-name" label="Address name, optional" name="name" defaultValue="admin" addon={DOMAIN} problem={refusal(checkSubdomainName("admin", nobody))} />
            <Field id="kit-password" label="Password" type="password" name="password" problem={refusal(checkPassword(""))} />
            <Check label="Not ticked" name="a" />
            <Check label="Ticked" name="b" defaultChecked />
            <Check label="Cannot be changed" name="c" disabled />
          </Form>
        </Part>
        <Part title="Filters">
          <Filters action={HERE} method="post">
            <FilterText label="Name or title" />
            <FilterSelect label="State" name="state" choices={[["", "Any state"], ...STATE_CHOICES]} />
            <Button>Filter</Button>
          </Filters>
        </Part>
        <Part title="Upload">
          <Form action={HERE} encType="multipart/form-data">
            <Slot id="kit-file" next={4} label="Drop the next version here" maxBytes={DEFAULT_MAX_UPLOAD_BYTES}>
              <Button kind="primary">Upload</Button>
            </Slot>
          </Form>
          <Problem message={refusal(checkChosenFile({ name: "page.pdf", size: 1 }, { maxBytes: DEFAULT_MAX_UPLOAD_BYTES }))} />
          <Problem message={ONE_FILE_MESSAGE} />
          <Problem message={tooLargeMessage(DEFAULT_MAX_UPLOAD_BYTES)} warning />
        </Part>
        <Part title="Notices">
          <Notice>
            <label className="label" htmlFor="kit-link">
              {"Preview link for v3, works until "}
              <Time at={THEN} ahead />
            </label>
            <CopyText id="kit-link" value="https://festival.example.com/__preview/made-up" />
          </Notice>
          <Notice role="status">{PASSWORD_CHANGED}</Notice>
        </Part>
        <Part title="Versions">
          <Versions>
            {(["draft", "live", "earlier"] as const).map((state, i) => (
              <VersionRow
                key={state}
                version={{ id: i, number: 3 - i, fileName: `festival-v${3 - i}.html`, sizeBytes: 217_000, createdAt: THEN, by: PERSON, state }}
                to={{ preview: HERE, publish: HERE }}
                preview
                publish
              />
            ))}
          </Versions>
        </Part>
        <Part title="Log">
          <Log entries={[{ at: THEN, who: PERSON, what: "Published", detail: "v2" }, { at: null, who: PERSON, what: "Created the site", detail: "" }]} />
        </Part>
        <Part title="Table">
          <Table headings={["Email", "Permissions"]}>
            <GroupRow columns={2} label="2026-09-21" />
            <tr>
              <td>{PERSON}</td>
              <td>{PERMISSION_WORDS.owner}</td>
            </tr>
          </Table>
        </Part>
      </Page>
    </Shell>
  );
}
