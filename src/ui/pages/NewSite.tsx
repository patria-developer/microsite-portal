import { useEffect, useRef, useState } from "react";
import { checkSubdomainName, nameFromTitle } from "../../rules/subdomain";
import type { BarData } from "../kit/Bar";
import { Button } from "../kit/Button";
import { Field } from "../kit/Field";
import { Form } from "../kit/Form";
import { HeroPlate } from "../kit/Plate";
import { Page, Shell } from "../kit/Shell";
import { Beside } from "../kit/Beside";
import { Slot, SlotProblem, useVerdict } from "../kit/Slot";
import { State } from "../kit/State";
import { CHOOSE_AGAIN } from "../words";

export type NewSiteProps = {
  bar: BarData;
  domain: string;
  maxBytes: number;
  title: string;
  name: string;
  /** Names in use, so that "is free" in a refusal is true. */
  taken: string[];
  errors: { title?: string; name?: string; file?: string };
  /** The file was sent and has to be chosen again. */
  refused: boolean;
};

export function NewSite({ bar, domain, maxBytes, title, name, taken, errors, refused }: NewSiteProps) {
  const [typed, setTyped] = useState({ title, name });
  const file = useVerdict(errors.file);
  const form = useRef<HTMLDivElement>(null);

  const read = () => {
    const fields = new FormData(form.current!.querySelector("form")!);
    setTyped({ title: String(fields.get("title")), name: String(fields.get("name")) });
  };
  // What was typed before the script arrived.
  useEffect(read, []);

  const isTaken = (candidate: string) => taken.includes(candidate);
  const wanted = typed.name.trim();
  const suggested = typed.title.trim() ? nameFromTitle(typed.title, isTaken) : "";
  const check = wanted ? checkSubdomainName(typed.name, isTaken) : null;
  // The server's own words stay until the name is changed.
  const nameProblem = typed.name === name ? errors.name : check && !check.ok ? check.message : undefined;
  const address = wanted.toLowerCase() || suggested || "…";

  return (
    <Shell bar={bar} current="sites">
      <Page title="New site">
        <Beside
          ref={form}
          form={
            <Form action="/sites" encType="multipart/form-data" className="form" onInput={read}>
              <Field id="title" label="Title" name="title" defaultValue={title} problem={errors.title} />
              <Field
                id="name"
                label="Address name, optional"
                name="name"
                defaultValue={name}
                placeholder={suggested}
                addon={domain}
                autoCapitalize="none"
                spellCheck={false}
                problem={nameProblem}
                live={typed.name !== name}
              />
              <div className="field">
                <Slot id="file" next={1} label="HTML file" maxBytes={maxBytes} verdict={file.verdict} onVerdict={file.say} />
                <SlotProblem id="file" verdict={file.verdict} />
                {refused && <p className="hint">{CHOOSE_AGAIN}</p>}
              </div>
              <div className="actions">
                <Button kind="primary" busy="Uploading">
                  Create site
                </Button>
                <a href="/">Cancel</a>
              </div>
            </Form>
          }
        >
          <HeroPlate name={address} domain={domain} state="unpublished" named>
            <div>
              <div className="t-part">{typed.title}</div>
              <State state="unpublished" liveNumber={null} />
            </div>
          </HeroPlate>
          <p className="quiet">The site gets this address. Nobody can open it until a version is published.</p>
        </Beside>
      </Page>
    </Shell>
  );
}
