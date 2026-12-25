const MINUTE = 60;
const HOUR = 60 * MINUTE;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

const count = (n: number, unit: string) => `${n} ${unit}${n === 1 ? "" : "s"} ago`;
const sameDay = (a: Date, b: Date) => a.toDateString() === b.toDateString();

const two = (n: number) => String(n).padStart(2, "0");

/** The local date and time in full, such as "26 Dec 2026, 14:03". */
export function dateTimeWords(at: number): string {
  const d = new Date(at * 1000);
  return `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}, ${two(d.getHours())}:${two(d.getMinutes())}`;
}

/** A time for people, both given in seconds. Days are the days of whoever reads it. */
export function timeWords(at: number, now: number): string {
  const ago = now - at;
  // Also a time a little ahead of this clock.
  if (ago < MINUTE) return "just now";
  if (ago < HOUR) return count(Math.floor(ago / MINUTE), "minute");
  const then = new Date(at * 1000);
  const today = new Date(now * 1000);
  if (sameDay(then, today)) return count(Math.floor(ago / HOUR), "hour");
  if (sameDay(then, new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1))) return "yesterday";
  const date = `${then.getDate()} ${MONTHS[then.getMonth()]}`;
  return then.getFullYear() === today.getFullYear() ? date : `${date} ${then.getFullYear()}`;
}
