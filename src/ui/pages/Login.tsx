import { Button } from "../kit/Button";
import { Door } from "../kit/Door";
import { Field } from "../kit/Field";
import { Form } from "../kit/Form";
import { Problem } from "../kit/Problem";

export type LoginProps = { name: string; domain: string; email: string; error?: string };

export function Login({ name, domain, email, error }: LoginProps) {
  return (
    <Door name={name} domain={domain}>
      <Form action="/login" className="form">
        <h1 className="t-page">Sign in</h1>
        <Problem message={error} />
        <Field id="email" label="Email" type="email" name="email" defaultValue={email} autoComplete="username" required />
        <Field id="password" label="Password" type="password" name="password" autoComplete="current-password" required />
        <Button kind="primary" busy="Signing in">
          Sign in
        </Button>
      </Form>
    </Door>
  );
}
