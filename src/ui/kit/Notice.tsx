import { useEffect, useRef, useState, type ReactNode } from "react";
import { ScriptButton } from "./Button";

/** Something that happened, said once. */
export function Notice({ role, children }: { role?: "status"; children: ReactNode }) {
  return (
    <section className="notice" role={role}>
      {children}
    </section>
  );
}

/** A link to hand on: the text to select, and a button that copies it where the browser allows that. */
export function CopyText({ id, value }: { id: string; value: string }) {
  const input = useRef<HTMLInputElement>(null);
  const [canCopy, setCanCopy] = useState(false);
  const [copied, setCopied] = useState(false);
  useEffect(() => setCanCopy(Boolean(navigator.clipboard)), []);

  const copy = () => {
    navigator.clipboard.writeText(value).then(
      () => setCopied(true),
      () => input.current?.select(),
    );
  };

  return (
    <div className="copy">
      <input ref={input} id={id} className="input" readOnly value={value} />
      {canCopy && (
        <ScriptButton small onClick={copy}>
          {copied ? "Copied" : "Copy"}
        </ScriptButton>
      )}
    </div>
  );
}
