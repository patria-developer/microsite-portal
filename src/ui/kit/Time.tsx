import { useEffect, useState } from "react";
import { dateTimeWords, timeWords } from "../../rules/timeWords";

/** Seconds since 1970, or null for a stored time that is not one. */
export type Stamp = number | null;

/** Now, in seconds, once the page runs in a browser; before that nothing, so both sides write the same. */
export function useNow(): number | null {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => setNow(Date.now() / 1000), []);
  return now;
}

/**
 * The server writes UTC and says so; a browser turns it into words. A time that lies ahead, such as
 * the end of a link, stays a date and a time.
 */
export function Time({ at, ahead }: { at: Stamp; ahead?: boolean }) {
  const now = useNow();
  if (at === null) return "unknown";
  const iso = new Date(at * 1000).toISOString();
  if (now === null) return <time dateTime={iso}>{`${iso.slice(0, 10)} ${iso.slice(11, 16)} UTC`}</time>;
  return (
    <time dateTime={iso} title={dateTimeWords(at)}>
      {ahead ? dateTimeWords(at) : timeWords(at, now)}
    </time>
  );
}
