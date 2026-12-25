import { useEffect, useRef, useState, type DragEvent, type ReactNode } from "react";
import { ONE_FILE_MESSAGE, checkChosenFile, formatBytes } from "../../rules/upload";
import { Problem } from "./Problem";

/** What is wrong with the chosen file. "refused": it is not sent. Otherwise it is a warning. */
export type Verdict = { message: string; refused: boolean };

/** The words about the file: the server's until a file is chosen here. */
export function useVerdict(fromServer?: string) {
  const [own, setOwn] = useState<Verdict | null | undefined>(undefined);
  const verdict = own !== undefined ? own : fromServer ? { message: fromServer, refused: true } : null;
  return { verdict, say: setOwn, untouched: own === undefined };
}

const describedBy = (id: string) => `${id}-problem`;

/** The words about the file of the slot with this id. */
export function SlotProblem({ id, verdict }: { id: string; verdict: Verdict | null }) {
  return <Problem id={describedBy(id)} message={verdict?.message} warning={verdict ? !verdict.refused : false} />;
}

type Props = {
  id: string;
  /** The number the file will get. */
  next: number;
  label: string;
  maxBytes: number;
  verdict?: Verdict | null;
  /** Told what is wrong with the file, or nothing when it is fine. */
  onVerdict?: (verdict: Verdict | null) => void;
  children?: ReactNode;
};

const carriesFiles = (e: globalThis.DragEvent) => e.dataTransfer?.types.includes("Files") ?? false;

/**
 * Where the next version goes: choose a file, or drop it here. The browser stops only what cannot have
 * changed since the page was sent: no file, a name that is not .html, an empty file. The limit can have
 * been raised since, so a file above the page's limit gets a warning and the server decides.
 */
export function Slot({ id, next, label, maxBytes, verdict, onVerdict, children }: Props) {
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  // For the listener on the form, which is added once.
  const latest = useRef({ verdict, onVerdict });
  latest.current = { verdict, onVerdict };

  const judge = () => {
    const file = input.current?.files?.[0];
    if (!file) return;
    const check = checkChosenFile({ name: file.name, size: file.size }, { maxBytes });
    if (check.ok) return latest.current.onVerdict?.(null);
    const refused = check.code !== "too-large";
    if (refused) input.current!.value = "";
    latest.current.onVerdict?.({ message: check.message, refused });
  };

  useEffect(() => {
    // A file chosen before the script arrived.
    judge();
    const form = input.current!.form;
    const needsFile = (event: Event) => {
      if (input.current!.files?.length) return;
      event.preventDefault();
      // Why the last file was refused says more than that there is none.
      if (latest.current.verdict?.refused) return;
      const check = checkChosenFile(null, { maxBytes });
      if (!check.ok) latest.current.onVerdict?.({ message: check.message, refused: true });
    };
    form?.addEventListener("submit", needsFile);
    // A file dropped beside the slot would leave the page and lose the form.
    const keep = (e: globalThis.DragEvent) => carriesFiles(e) && e.preventDefault();
    window.addEventListener("dragover", keep);
    window.addEventListener("drop", keep);
    return () => {
      form?.removeEventListener("submit", needsFile);
      window.removeEventListener("dragover", keep);
      window.removeEventListener("drop", keep);
    };
  }, []);

  const drop = (event: DragEvent) => {
    event.preventDefault();
    setOver(false);
    const { files } = event.dataTransfer;
    if (files.length > 1) {
      // The file chosen before goes too: what was just dropped must not be answered by sending that one.
      input.current!.value = "";
      return onVerdict?.({ message: ONE_FILE_MESSAGE, refused: true });
    }
    if (!files.length) return;
    input.current!.files = files;
    judge();
  };
  const hover = (event: DragEvent) => {
    event.preventDefault();
    setOver(true);
  };
  const leave = (event: DragEvent) => {
    if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOver(false);
  };

  return (
    <div className="slot" data-over={over || undefined} onDragOver={hover} onDragLeave={leave} onDrop={drop}>
      <div className="version-n">{`v${next}`}</div>
      <div className="field">
        <label htmlFor={id}>{label}</label>
        <input
          ref={input}
          id={id}
          type="file"
          name="file"
          accept=".html,.htm"
          onChange={judge}
          aria-invalid={verdict?.refused || undefined}
          aria-describedby={verdict ? describedBy(id) : undefined}
        />
        <p className="hint quiet t-small">{`One .html file, up to ${formatBytes(maxBytes)}.`}</p>
      </div>
      {children && <div className="actions">{children}</div>}
    </div>
  );
}
