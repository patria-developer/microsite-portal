import type { BarData } from "../kit/Bar";
import { Beside } from "../kit/Beside";
import { Button } from "../kit/Button";
import { Field } from "../kit/Field";
import { Form } from "../kit/Form";
import { Notice } from "../kit/Notice";
import { Problem } from "../kit/Problem";
import { Page, Shell } from "../kit/Shell";
import { PASSWORD_CHANGED } from "../words";

export type AccountProps = { bar: BarData; email: string; may: string[]; error?: string; changed: boolean };

export function Account({ bar, email, may, error, changed }: AccountProps) {
  return (
    <Shell bar={bar} current="account">
      <Page title="Account" line={email}>
        <Beside
          form={
            <Form action="/account/password" className="form">
              <h2 className="t-part">Change password</h2>
              {changed && <Notice role="status">{PASSWORD_CHANGED}</Notice>}
              <Problem message={error} />
              <Field id="current" label="Current password" type="password" name="current_password" autoComplete="current-password" required />
              <Field id="new" label="New password" type="password" name="new_password" autoComplete="new-password" required />
              <Button kind="primary" busy="Saving">
                Change password
              </Button>
            </Form>
          }
        >
          <h2 className="t-part">Permissions</h2>
          {may.map((line) => (
            <p key={line}>{line}</p>
          ))}
        </Beside>
      </Page>
    </Shell>
  );
}
