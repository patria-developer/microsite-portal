import { createContext, useId, useRef, useState, useSyncExternalStore, type ComponentProps, type MouseEvent, type SubmitEvent } from "react";
import { IDLE, step, type SendingEvent } from "./sending";

/**
 * What a button of a form has to know: "sender" is the button that sent it, while the browser is still
 * waiting for the answer, and "blocked" says that the form cannot be sent again yet.
 */
export const Sending = createContext<{ sender: HTMLElement | null; blocked: boolean }>({ sender: null, blocked: false });

type Navigation = EventTarget;
type Navigate = Event & { destination: { sameDocument: boolean } };

// One state for the whole page: a form that is sent ends the navigation of the form sent before it.
let state = IDLE;
let unlisten = () => {};
const watchers = new Set<() => void>();

/** "now" is on the clock of events and of performance.now, which setting the computer's clock does not move. */
function dispatch(event: SendingEvent, now = performance.now()): boolean {
  const next = step(state, event, now);
  if (next.state !== state) {
    state = next.state;
    for (const watcher of watchers) watcher();
  }
  return next.prevent;
}

function listen(): () => void {
  const navigation = (window as unknown as { navigation?: Navigation }).navigation;
  const began = (e: Event) => void ((e as Navigate).destination.sameDocument || dispatch({ type: "navigate" }));
  const failed = () => {
    dispatch({ type: "navigateError" });
    // Later, so that a navigation that begins in the same go is counted first.
    setTimeout(() => dispatch({ type: "settle" }));
  };
  const shown = () => dispatch({ type: "pageshow" });
  const key = (e: KeyboardEvent) => void (e.key === "Escape" && dispatch({ type: "escape" }));
  window.addEventListener("pageshow", shown);
  // Also where there is a Navigation API: not every browser reports every stopped load there.
  window.addEventListener("keydown", key);
  navigation?.addEventListener("navigate", began);
  navigation?.addEventListener("navigateerror", failed);
  return () => {
    window.removeEventListener("pageshow", shown);
    window.removeEventListener("keydown", key);
    navigation?.removeEventListener("navigate", began);
    navigation?.removeEventListener("navigateerror", failed);
  };
}

function subscribe(watcher: () => void): () => void {
  if (!watchers.size) unlisten = listen();
  watchers.add(watcher);
  return () => {
    watchers.delete(watcher);
    if (watchers.size) return;
    unlisten();
    state = IDLE;
  };
}

/** A form that posts as any form does, and once script is there is not sent twice by a double press. */
export function Form({ children, ...props }: ComponentProps<"form">) {
  const id = useId();
  const busy = useSyncExternalStore(subscribe, () => state.busy.includes(id), () => false);
  const blocked = useSyncExternalStore(subscribe, () => state.blocked.includes(id), () => false);
  const [sender, setSender] = useState<HTMLElement | null>(null);
  // A submit does not say which keys were held, or when the person pressed; the click that caused it does,
  // also when it was a key that pressed.
  const press = useRef<{ held: boolean; at: number } | null>(null);

  const click = (e: MouseEvent) => {
    press.current = { held: e.ctrlKey || e.metaKey || e.shiftKey || e.altKey, at: e.nativeEvent.timeStamp };
  };

  const submit = (event: SubmitEvent<HTMLFormElement>) => {
    const by = press.current;
    press.current = null;
    // Stopped already, by a part that found something wrong.
    if (event.defaultPrevented) return;
    const submitter = (event.nativeEvent as unknown as { submitter?: HTMLElement | null }).submitter ?? null;
    const elsewhere = by?.held || Boolean(submitter?.getAttribute("formtarget") || event.currentTarget.getAttribute("target"));
    if (dispatch({ type: "submit", form: id, elsewhere }, by?.at)) return event.preventDefault();
    const until = state.until[id]!;
    setTimeout(() => dispatch({ type: "expire", form: id, until }), until - performance.now());
    if (!elsewhere) setSender(submitter ?? event.currentTarget);
  };

  return (
    <form method="post" {...props} onClickCapture={click} onSubmit={submit}>
      <Sending value={{ sender: busy ? sender : null, blocked }}>{children}</Sending>
    </form>
  );
}
