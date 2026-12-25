// What a sent form means for its page: the block on a second send, and the busy label, in the orders a
// browser can tell it things. The clock is the test's own.
import { expect, test } from "bun:test";
import { BLOCK_MS, IDLE, step, type Sending, type SendingEvent } from "../../src/ui/kit/sending";

const submit = (form: string, elsewhere = false): SendingEvent => ({ type: "submit", form, elsewhere });
const navigate: SendingEvent = { type: "navigate" };
const failed: SendingEvent = { type: "navigateError" };
const settle: SendingEvent = { type: "settle" };
const escape: SendingEvent = { type: "escape" };
const pageshow: SendingEvent = { type: "pageshow" };
/** Moves the clock on. */
const wait = (ms: number) => ({ ms });

/** Runs the events and says after each submit whether it was stopped. */
function run(...events: (SendingEvent | { ms: number })[]) {
  let state: Sending = IDLE;
  let now = 1000;
  const stopped: boolean[] = [];
  for (const event of events) {
    if ("ms" in event) {
      now += event.ms;
      continue;
    }
    const next = step(state, event, now);
    state = next.state;
    if (event.type === "submit") stopped.push(next.prevent);
  }
  return { busy: state.busy, blocked: state.blocked, stopped };
}

test("a double press inside the block is prevented, up to its last moment", () => {
  expect(BLOCK_MS).toBe(3000);
  expect(run(submit("a"), submit("a"), wait(BLOCK_MS - 1), submit("a")).stopped).toEqual([false, true, true]);
});

test("a press after the block goes through, whatever the button reads, and blocks anew", () => {
  expect(run(submit("a"), navigate, wait(BLOCK_MS), submit("a"), submit("a"))).toEqual({ busy: ["a"], blocked: ["a"], stopped: [false, false, true] });
});

test("a press that was prevented does not make the block longer", () => {
  expect(run(submit("a"), wait(2000), submit("a"), wait(1000), submit("a")).stopped).toEqual([false, true, false]);
});

test("a send with a key held shows no label and blocks all the same", () => {
  expect(run(submit("a", true))).toEqual({ busy: [], blocked: ["a"], stopped: [false] });
  expect(run(submit("a", true), submit("a"), submit("a", true))).toEqual({ busy: [], blocked: ["a"], stopped: [false, true, true] });
  expect(run(submit("a"), submit("a", true)).stopped).toEqual([false, true]);
});

test("one form's block is not another's", () => {
  expect(run(submit("a"), submit("b")).stopped).toEqual([false, false]);
});

test("Escape and showing the page again restore the label, and neither lifts a block early", () => {
  for (const event of [escape, pageshow]) {
    expect(run(submit("a"), submit("b"), navigate, event, submit("a"))).toEqual({ busy: [], blocked: ["a", "b"], stopped: [false, false, true] });
  }
});

test("a page shown again after the time of a block no longer has it", () => {
  expect(run(submit("a"), wait(BLOCK_MS), pageshow).blocked).toEqual([]);
});

test("a stop that the browser reports nothing about leaves the label, and a later press goes through", () => {
  // Stopped before the browser announced it, or in a browser that never says.
  expect(run(submit("a"), wait(BLOCK_MS), submit("a"))).toEqual({ busy: ["a"], blocked: ["a"], stopped: [false, false] });
  expect(run(submit("a"), navigate, wait(60_000)).busy).toEqual(["a"]);
});

test("a press made inside the block and handled after it is prevented, also once the look has ended", () => {
  const sent = step(IDLE, submit("a"), 1000).state;
  const over = step(sent, { type: "expire", form: "a", until: 1000 + BLOCK_MS }, 1000 + BLOCK_MS).state;
  expect(over.blocked).toEqual([]);
  // The time of a submit is the time of its press.
  expect(step(over, submit("a"), 1500).prevent).toBe(true);
  expect(step(step(over, pageshow, 9000).state, submit("a"), 1500).prevent).toBe(true);
});

test("a timer ends its own block and no newer one", () => {
  const first: SendingEvent = { type: "expire", form: "a", until: 1000 + BLOCK_MS };
  expect(run(submit("a"), wait(BLOCK_MS), first).blocked).toEqual([]);
  expect(run(submit("a"), wait(BLOCK_MS), submit("a"), first, submit("a"))).toMatchObject({ blocked: ["a"], stopped: [false, false, true] });
});

test("another form takes the page's navigation over, and neither label is lost", () => {
  // As Chromium does it: the old navigation ends when the new form is sent, and the new one is said to
  // begin only later, after the moment given to it.
  expect(run(submit("a"), navigate, submit("b"), failed, settle, navigate).busy).toEqual(["a", "b"]);
  // Or with the new one said first.
  expect(run(submit("a"), navigate, submit("b"), navigate, failed, settle).busy).toEqual(["a", "b"]);
  expect(run(submit("a"), navigate, submit("b"), failed, navigate, settle).busy).toEqual(["a", "b"]);
});

test("a stopped load that is reported restores every label", () => {
  expect(run(submit("a"), navigate, failed, settle).busy).toEqual([]);
  expect(run(submit("a"), navigate, submit("b"), failed, settle, navigate, failed, settle).busy).toEqual([]);
});

test("a failure from before anyone counted does not end a later navigation", () => {
  expect(run(failed, submit("a"), navigate, settle).busy).toEqual(["a"]);
});

test("showing the page again starts the count again", () => {
  expect(run(navigate, pageshow, submit("a"), navigate, failed, settle).busy).toEqual([]);
});
