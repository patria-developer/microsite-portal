import { useContext, useEffect, useRef, useState, type ComponentProps, type ReactNode } from "react";
import { Sending } from "./Form";

type Look = { kind?: "primary" | "stop" | "solid" | "plain"; small?: boolean };

const classes = ({ kind = "plain", small }: Look) => ["btn", kind !== "plain" && `btn-${kind}`, small && "btn-small"].filter(Boolean).join(" ");

/** Sends its form. While it waits for the answer it says what it is doing; for a moment it also cannot be pressed. */
export function Button({ kind, small, busy, held = false, children, ...props }: Look & { busy?: string; held?: boolean } & ComponentProps<"button">) {
  const { sender, blocked } = useContext(Sending);
  const ref = useRef<HTMLButtonElement>(null);
  const [sent, setSent] = useState(false);
  // "held" shows the waiting look where nothing is sent.
  const waiting = held || sent;
  useEffect(() => setSent(sender !== null && (sender === ref.current || sender === ref.current?.form)), [sender]);
  return (
    <button {...props} ref={ref} className={classes({ kind, small })} aria-busy={waiting || undefined} data-blocked={blocked || held || undefined}>
      {waiting && busy ? busy : children}
    </button>
  );
}

/** A link that looks like a button. */
export function ButtonLink({ kind, small, children, ...props }: Look & ComponentProps<"a"> & { children: ReactNode }) {
  return (
    <a {...props} className={classes({ kind, small })}>
      {children}
    </a>
  );
}

/** A button that only script can serve, so it does not exist without script. */
export function ScriptButton({ small, children, onClick }: { small?: boolean; children: ReactNode; onClick: () => void }) {
  const [ready, setReady] = useState(false);
  useEffect(() => setReady(true), []);
  return ready ? (
    <button type="button" className={classes({ small })} onClick={onClick}>
      {children}
    </button>
  ) : null;
}
