import type { ComponentProps } from "react";
import { Problem } from "./Problem";

type Props = ComponentProps<"input"> & { id: string; label: string; hint?: string; problem?: string | null; live?: boolean; addon?: string; narrow?: boolean };

/** A labelled input. It is uncontrolled, so that what was typed before the script arrived stays. */
export function Field({ id, label, hint, problem, live, addon, narrow, ...input }: Props) {
  const box = <input {...input} id={id} className="input" aria-invalid={problem ? true : undefined} aria-describedby={problem ? `${id}-problem` : undefined} />;
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      {addon ? (
        <div className={narrow ? "join join-narrow" : "join"}>
          {box}
          <span className="addon">{addon}</span>
        </div>
      ) : (
        box
      )}
      {hint && <p className="hint">{hint}</p>}
      <Problem id={`${id}-problem`} message={problem} live={live} />
    </div>
  );
}
