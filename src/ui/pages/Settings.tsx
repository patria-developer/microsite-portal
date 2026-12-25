import { useEffect, useRef, useState } from "react";
import { HARD_MAX_UPLOAD_BYTES, MB, parseLimitMb } from "../../rules/upload";
import type { BarData } from "../kit/Bar";
import { Beside } from "../kit/Beside";
import { Button } from "../kit/Button";
import { Field } from "../kit/Field";
import { Form } from "../kit/Form";
import { Problem } from "../kit/Problem";
import { Page, Shell } from "../kit/Shell";
import { Slot } from "../kit/Slot";

export type SettingsProps = { bar: BarData; value: string; maxBytes: number; error?: string };

export function Settings({ bar, value, maxBytes, error }: SettingsProps) {
  const [typed, setTyped] = useState(value);
  const side = useRef<HTMLDivElement>(null);
  const read = () => setTyped(side.current!.querySelector<HTMLInputElement>("#max")!.value);
  // What was typed before the script arrived.
  useEffect(read, []);
  // Script only: without it the slot says the stored limit, also when a refused number is in the field.
  const [ready, setReady] = useState(false);
  useEffect(() => setReady(true), []);
  const limit = parseLimitMb(typed);

  return (
    <Shell bar={bar} current="settings">
      <Page title="Settings">
        <Beside
          ref={side}
          form={
            <Form action="/settings" className="form" onInput={read}>
              <Problem message={error} />
              <Field id="max" label={`Upload size limit in MB, 1 to ${HARD_MAX_UPLOAD_BYTES / MB}`} name="max_upload_mb" inputMode="numeric" defaultValue={value} addon="MB" narrow />
              <Button kind="primary" busy="Saving">
                Save
              </Button>
            </Form>
          }
        >
          {/* The slot as the team sees it. It is a picture of it: nothing here takes a file. */}
          <div inert>
            <Slot id="slot-sample" next={1} label="HTML file" maxBytes={ready && limit.ok ? limit.bytes : maxBytes} />
          </div>
        </Beside>
      </Page>
    </Shell>
  );
}
