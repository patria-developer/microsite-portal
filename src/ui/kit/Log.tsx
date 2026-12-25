import { Time, type Stamp } from "./Time";

export type LogEntry = { at: Stamp; who: string; what: string; detail: string };

/** What happened, newest first. */
export function Log({ entries }: { entries: LogEntry[] }) {
  return (
    <ol className="log">
      {entries.map((entry, i) => (
        <li key={i}>
          <span className="log-what">{entry.what}</span>
          <span className="log-who">
            {`${[entry.detail, entry.who].filter(Boolean).join(", ")}, `}
            <Time at={entry.at} />
          </span>
        </li>
      ))}
    </ol>
  );
}
