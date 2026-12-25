/**
 * What a sent form means for its page, as a state machine of its own. It keeps two separate things.
 *
 * The block: a form that was sent cannot be sent again for BLOCK_MS. Only time ends it, and nothing else
 * stops a send, so a button can never be stuck. It goes by when a press was made, not by when the page got
 * to it: a browser that is busy loading can hand a second press over seconds late.
 *
 * The label: the button reads busy from the send until the browser says that nothing is being loaded any
 * more. Not every browser says so for every stopped load, so the label decides nothing.
 *
 * For the label, a newer navigation that replaces an older one ends the older one, and only when nothing is
 * left in flight did the person stop the load. A browser ends the older one as soon as the newer form is
 * sent, and says that the newer one began only later. So a sent form counts too, as "unannounced".
 */

/** How long a sent form cannot be sent again. A judgment: longer than a double press, short enough to retry. */
export const BLOCK_MS = 3000;

export type Sending = {
  /** For each form that was sent, the time its block ends. It stays: a press made before then may still arrive. */
  until: Readonly<Record<string, number>>;
  /** The forms whose button looks blocked. */
  blocked: readonly string[];
  /** The forms whose button reads busy. */
  busy: readonly string[];
  unannounced: number;
  started: number;
  ended: number;
};

export type SendingEvent =
  /** "elsewhere": the answer opens in another window or tab, or may, so this page shows no waiting. */
  | { type: "submit"; form: string; elsewhere: boolean }
  /** The time of one block is up. "until" says which block, so that a late timer ends no newer one. */
  | { type: "expire"; form: string; until: number }
  /** The Navigation API said that a navigation to another document began, or that one failed. */
  | { type: "navigate" }
  | { type: "navigateError" }
  /** A moment after a failure, when a navigation that replaced the failed one has said that it began. */
  | { type: "settle" }
  /** The page is shown again, also after Back. */
  | { type: "pageshow" }
  /** The key that stops a load. */
  | { type: "escape" };

export const IDLE: Sending = { until: {}, blocked: [], busy: [], unannounced: 0, started: 0, ended: 0 };

/**
 * The next state, and whether a submit must be stopped. "now" is in milliseconds, from a clock that only
 * goes on. For a submit it is the time of the press that caused it.
 */
export function step(state: Sending, event: SendingEvent, now: number): { state: Sending; prevent: boolean } {
  const to = (next: Sending, prevent = false) => ({ state: next, prevent });
  switch (event.type) {
    case "submit": {
      if (now < (state.until[event.form] ?? 0)) return to(state, true);
      const add = (forms: readonly string[]) => (forms.includes(event.form) ? forms : [...forms, event.form]);
      const sent = { ...state, until: { ...state.until, [event.form]: now + BLOCK_MS }, blocked: add(state.blocked) };
      return to(event.elsewhere ? sent : { ...sent, busy: add(state.busy), unannounced: state.unannounced + 1 });
    }
    case "expire":
      return to(state.until[event.form] === event.until ? { ...state, blocked: state.blocked.filter((form) => form !== event.form) } : state);
    case "navigate":
      return to({ ...state, started: state.started + 1, unannounced: Math.max(state.unannounced - 1, 0) });
    case "navigateError":
      // One that began before anyone counted cannot end more than began.
      return to({ ...state, ended: Math.min(state.ended + 1, state.started) });
    case "settle":
      return to(!state.unannounced && state.started === state.ended && state.busy.length ? { ...state, busy: [] } : state);
    case "pageshow":
      // A block whose time passed while the page was away no longer shows either: its timer stood still.
      return to({ ...IDLE, until: state.until, blocked: state.blocked.filter((form) => now < state.until[form]!) });
    case "escape":
      return to(state.busy.length ? { ...state, busy: [], unannounced: 0 } : state);
  }
}
