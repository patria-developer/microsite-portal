// What the script adds to the pages, on a stand-in for a browser: each page as the server draws it, then
// taken over by React, as client.tsx does. Layout, real navigation and view transitions are not here.
import { afterAll, afterEach, beforeAll, expect, spyOn, test } from "bun:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";
import { act, createElement, type ComponentType } from "react";
import type { Root } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { DEFAULT_MAX_UPLOAD_BYTES, MB, ONE_FILE_MESSAGE, checkChosenFile, tooLargeMessage } from "../../src/rules/upload";
import { BLOCK_MS } from "../../src/ui/kit/sending";
import { pages, type PageName, type PropsOf } from "../../src/ui/registry";

const URL_HERE = "http://portal.localhost:4400/";
let hydrateRoot: typeof import("react-dom/client").hydrateRoot;
beforeAll(async () => {
  GlobalRegistrator.register({ url: URL_HERE });
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  // Only now: React looks for a document when it is first loaded.
  ({ hydrateRoot } = await import("react-dom/client"));
});
afterAll(async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: false });
  await GlobalRegistrator.unregister();
});

let root: Root | undefined;
const problems: unknown[] = [];
let stopRecording = () => {};
afterEach(async () => {
  await act(async () => root?.unmount());
  root = undefined;
  stopRecording();
  delete (window as { navigation?: unknown }).navigation;
  document.documentElement.removeAttribute("data-theme");
  document.body.innerHTML = "";
  expect(problems.splice(0)).toEqual([]);
});

type Sent = { form: string; stopped: boolean };

/** Draws the page as the server does, lets "early" act on it, then hydrates it. */
async function show<N extends PageName>(name: N, props: PropsOf<N>, early?: (box: HTMLElement) => void) {
  const element = createElement(pages[name].view as ComponentType<object>, props as object);
  const box = document.body.appendChild(document.createElement("div"));
  box.innerHTML = renderToString(element);
  early?.(box);
  // What would leave the page: noted, whether the page stopped it itself, and held back.
  const sent: Sent[] = [];
  const record = (e: Event) => {
    sent.push({ form: (e.target as HTMLFormElement).getAttribute("action")!, stopped: e.defaultPrevented });
    e.preventDefault();
  };
  window.addEventListener("submit", record);
  const errors = spyOn(console, "error").mockImplementation((...args) => void problems.push(args));
  stopRecording = () => {
    window.removeEventListener("submit", record);
    errors.mockRestore();
  };
  await act(async () => {
    root = hydrateRoot(box, element, { onRecoverableError: (e) => problems.push(e) });
  });
  return { box, sent };
}

const find = <T extends Element = HTMLElement>(selector: string): T => {
  const found = document.querySelector<T>(selector);
  if (!found) throw new Error(`Nothing is ${selector}`);
  return found;
};
const click = (selector: string, keys: MouseEventInit = {}) =>
  act(async () => void find(selector).dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, ...keys })));
/** Sets a field as a person does: past React's own note of the value, then the event. */
const type = (selector: string, value: string, event = "input") =>
  act(async () => {
    const field = find<HTMLInputElement>(selector);
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field), "value")!.set!.call(field, value);
    field.dispatchEvent(new Event(event, { bubbles: true }));
  });
/** Puts a file into a file field. As in a browser, emptying the field's value takes it out. */
const choose = (selector: string, name: string, size = 20) =>
  act(async () => {
    const input = find<HTMLInputElement>(selector);
    let files = [new File([new Uint8Array(size)], name)];
    Object.defineProperty(input, "files", { configurable: true, get: () => files });
    Object.defineProperty(input, "value", { configurable: true, get: () => "", set: () => void (files = []) });
    input.dispatchEvent(new Event("change", { bubbles: true }));
  });
const words = (selector: string) => [...document.querySelectorAll(selector)].map((e) => e.textContent);
const later = () => act(async () => void (await new Promise((done) => setTimeout(done, 5))));

const bar = { email: "owner@example.com", team: true, settings: true };
const domain = ".example.com";
const newSite: PropsOf<"newSite"> = { bar, domain, maxBytes: DEFAULT_MAX_UPLOAD_BYTES, title: "", name: "", taken: [], errors: {}, refused: false };
const boardSite = (id: number, name: string, changedAt: number) =>
  ({ id, name, title: name, state: "live" as const, liveNumber: 1, waiting: null, changedAt, changedBy: null });
const board: PropsOf<"board"> = {
  bar, domain, q: "", state: "", sort: "changed", canCreate: true,
  sites: [boardSite(1, "bravo", 100), boardSite(2, "alpha", 200), boardSite(3, "charlie", 300)],
};
const sitePage: PropsOf<"site"> = {
  bar,
  domain,
  site: { id: 7, name: "festival", title: "Festival", state: "live", liveNumber: 1, url: "https://festival.example.com/" },
  sites: [{ id: 7, name: "festival", state: "live" }],
  versions: [{ id: 3, number: 1, fileName: "a.html", sizeBytes: 9, createdAt: 100, by: "owner@example.com", state: "live" }],
  activity: [],
  may: { create: true, preview: true, publish: true, offline: true, delete: true },
  maxBytes: DEFAULT_MAX_UPLOAD_BYTES,
};
const UPLOAD = 'form[action="/sites/7/versions"]';
const OFFLINE = 'form[action="/sites/7/offline"]';
const busy = () => words('button[aria-busy="true"]');
const blocked = () => words("button[data-blocked]");
const escape = () => act(async () => void window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })));
/** Waits until the time of a block is up. */
const blockOver = () => act(async () => void (await new Promise((done) => setTimeout(done, BLOCK_MS + 50))));

test("a file with a wrong name is refused with the rule's sentence, and the form is not sent", async () => {
  const { sent } = await show("newSite", newSite);
  await choose("#file", "notes.txt");
  const rule = checkChosenFile({ name: "notes.txt", size: 20 }, { maxBytes: DEFAULT_MAX_UPLOAD_BYTES });
  expect(words(".problem")).toEqual([rule.ok ? "" : rule.message]);
  const input = find("#file");
  expect([input.getAttribute("aria-invalid"), find(`#${input.getAttribute("aria-describedby")}`).textContent]).toEqual(["true", words(".problem")[0]!]);
  await click('form[action="/sites"] button');
  expect(sent).toEqual([{ form: "/sites", stopped: true }]);
  expect([busy(), words(".problem")]).toEqual([[], [rule.ok ? "" : rule.message]]);
});

test("without a file, or with an empty one, the form is not sent", async () => {
  const { sent } = await show("site", sitePage);
  await click(`${UPLOAD} button`);
  expect(words(".problem")).toEqual(["Choose an HTML file to upload."]);
  await choose("#file", "empty.html", 0);
  await click(`${UPLOAD} button`);
  expect(sent.map((s) => s.stopped)).toEqual([true, true]);
  expect(words(".problem")).toEqual(["This file is empty. Export the page again and upload it."]);
});

test("a file above the page's limit gets a warning and is sent: the limit may have been raised", async () => {
  const { sent } = await show("site", sitePage);
  await choose("#file", "big.html", DEFAULT_MAX_UPLOAD_BYTES + 1);
  expect(words(".problem.warning")).toEqual([tooLargeMessage(DEFAULT_MAX_UPLOAD_BYTES)]);
  expect([find("#file").getAttribute("aria-invalid"), find("#file").getAttribute("aria-describedby")]).toEqual([null, "file-problem"]);
  await click(`${UPLOAD} button`);
  expect(sent).toEqual([{ form: "/sites/7/versions", stopped: false }]);
  expect(busy()).toEqual(["Uploading"]);
});

test("the board's filter and order change the rows as the shared rule says, at once", async () => {
  await show("board", board);
  const names = () => words("li.site .plate-name");
  expect(names()).toEqual(["charlie", "alpha", "bravo"]);
  await type('select[name="sort"]', "name", "change");
  expect(names()).toEqual(["alpha", "bravo", "charlie"]);
  expect(location.search).toBe("?q=&state=&sort=name");
  await type('input[name="q"]', "ALP");
  expect(names()).toEqual(["alpha"]);
  await type('input[name="q"]', "");
  await type('select[name="state"]', "offline", "change");
  expect(words("main p")).toContain("Nothing matches this filter.");
});

test("what was typed before the script arrived is still there", async () => {
  await show("newSite", newSite, () => {
    find<HTMLInputElement>("#title").value = "Typed Early";
    find<HTMLInputElement>("#name").value = "my-early-name";
  });
  expect([find<HTMLInputElement>("#title").value, find<HTMLInputElement>("#name").value]).toEqual(["Typed Early", "my-early-name"]);
  expect(find(".plate-hero .plate-name").textContent).toBe("my-early-name");
});

test("a time is the server's text until the script runs, then words", async () => {
  const at = Math.floor(Date.now() / 1000) - 180;
  let before = "";
  await show("board", { ...board, sites: [boardSite(1, "bravo", at)] }, () => void (before = find("time").textContent!));
  expect(before).toBe(`${new Date(at * 1000).toISOString().slice(0, 16).replace("T", " ")} UTC`);
  expect(find("time").textContent).toBe("3 minutes ago");
});

test("the theme button is there only with script, and sets the attribute and the cookie", async () => {
  let before: (string | null)[] = [];
  await show("board", board, () => void (before = words(".bar button")));
  expect(before).toEqual(["Sign out"]);
  expect(words(".bar button")).toEqual(["Dark", "Sign out"]);
  await click('.bar button[type="button"]');
  expect([document.documentElement.getAttribute("data-theme"), document.cookie]).toEqual(["dark", "portal_theme=dark"]);
  await click('.bar button[type="button"]');
  expect(document.documentElement.getAttribute("data-theme")).toBeNull();
  // The cookie goes: the walk in a browser sees that, the stand-in keeps an emptied one.
  expect(document.cookie).not.toContain("=dark");
});

test("a second send inside the block is prevented, one after it is not, and the look follows the block", async () => {
  const { sent } = await show("site", sitePage);
  await click(`${OFFLINE} button`);
  expect([busy(), blocked()]).toEqual([["Saving"], ["Saving"]]);
  await click(`${OFFLINE} button`);
  expect(sent.map((s) => s.stopped)).toEqual([false, true]);
  await blockOver();
  // Still reading busy, and pressable.
  expect([busy(), blocked()]).toEqual([["Saving"], []]);
  await click(`${OFFLINE} button`);
  expect(sent.map((s) => s.stopped)).toEqual([false, true, false]);
  expect(blocked()).toEqual(["Saving"]);
}, 10_000);

test("a press made inside the block is prevented even when the page gets to it later", async () => {
  const { sent } = await show("site", sitePage);
  const made = performance.now();
  await click(`${OFFLINE} button`);
  await blockOver();
  const late = Object.defineProperty(new MouseEvent("click", { bubbles: true, cancelable: true }), "timeStamp", { value: made + 500 });
  await act(async () => void find(`${OFFLINE} button`).dispatchEvent(late));
  expect(sent.map((s) => s.stopped)).toEqual([false, true]);
}, 10_000);

test("Back restores the label, and the block keeps its own time", async () => {
  const { sent } = await show("site", sitePage);
  await click(`${OFFLINE} button`);
  await act(async () => void window.dispatchEvent(new Event("pageshow")));
  expect([busy(), blocked()]).toEqual([[], ["Take offline"]]);
  await click(`${OFFLINE} button`);
  expect(sent.map((s) => s.stopped)).toEqual([false, true]);
});

test("a click with a modifier key, or a form with a target, keeps the label and is blocked all the same", async () => {
  const { sent } = await show("site", sitePage);
  for (const key of ["shiftKey", "ctrlKey", "metaKey", "altKey"]) await click(`${OFFLINE} button`, { [key]: true });
  await click(`${OFFLINE} button`);
  expect([busy(), blocked(), sent.map((s) => s.stopped)]).toEqual([[], ["Take offline"], [false, true, true, true, true]]);
  find(UPLOAD).setAttribute("target", "_blank");
  await choose("#file", "next.html");
  await click(`${UPLOAD} button`);
  await click(`${UPLOAD} button`);
  expect([busy(), sent.slice(5).map((s) => s.stopped)]).toEqual([[], [false, true]]);
});

test("a second form keeps the first one's label; a reported stopped load restores both", async () => {
  const navigation = new EventTarget();
  Object.assign(window, { navigation });
  const tell = (name: string) =>
    act(async () => void navigation.dispatchEvent(Object.assign(new Event(name), { destination: { sameDocument: false } })));
  const { sent } = await show("site", sitePage);
  await click(`${OFFLINE} button`);
  await tell("navigate");
  await choose("#file", "next.html");
  await click(`${UPLOAD} button`);
  // As Chromium does it: the first navigation ends when the second form is sent, and the second is said to
  // begin only a task later.
  await tell("navigateerror");
  await later();
  await tell("navigate");
  await click(`${UPLOAD} button`);
  expect(sent.map((s) => s.stopped)).toEqual([false, false, true]);
  expect(busy()).toEqual(["Saving", "Uploading"]);
  await tell("navigateerror");
  await later();
  expect(busy()).toEqual([]);
});

test("a navigation that replaces the form's own, such as a link, leaves the label", async () => {
  const navigation = new EventTarget();
  Object.assign(window, { navigation });
  const tell = (name: string) => navigation.dispatchEvent(Object.assign(new Event(name), { destination: { sameDocument: false } }));
  await show("site", sitePage);
  await click(`${OFFLINE} button`);
  await act(async () => void tell("navigate"));
  // The old one ends and the new one begins in the same go.
  await act(async () => void (tell("navigateerror"), tell("navigate")));
  await later();
  expect(busy()).toEqual(["Saving"]);
});

test("Escape restores the label, with the Navigation API and without it", async () => {
  for (const navigation of [undefined, new EventTarget()]) {
    await act(async () => root?.unmount());
    stopRecording();
    document.body.innerHTML = "";
    Object.assign(window, { navigation });
    await show("site", sitePage);
    await click(`${OFFLINE} button`);
    expect(busy()).toEqual(["Saving"]);
    await escape();
    expect([busy(), blocked()]).toEqual([[], ["Take offline"]]);
  }
});

test("dropping several files takes the chosen one away, so nothing is sent until one is chosen", async () => {
  const { sent } = await show("site", sitePage);
  await choose("#file", "good.html");
  const drop = Object.assign(new Event("drop", { bubbles: true, cancelable: true }), {
    dataTransfer: { types: ["Files"], files: [new File(["a"], "a.html"), new File(["b"], "b.html")] },
  });
  await act(async () => void find(".slot").dispatchEvent(drop));
  expect(words(".problem")).toEqual([ONE_FILE_MESSAGE]);
  expect(find<HTMLInputElement>("#file").files!.length).toBe(0);
  await click(`${UPLOAD} button`);
  expect(sent.map((s) => s.stopped)).toEqual([true]);
  expect(words(".problem")).toEqual([ONE_FILE_MESSAGE]);
  await choose("#file", "one.html");
  await click(`${UPLOAD} button`);
  expect(sent.map((s) => s.stopped)).toEqual([true, false]);
});

test("a refusal in the slot is an alert", async () => {
  await show("site", sitePage);
  await choose("#file", "notes.txt");
  expect(find(".problem").getAttribute("role")).toBe("alert");
});

test("text already in the board's filter field when the script starts filters the rows", async () => {
  await show("board", board, () => void (find<HTMLInputElement>('input[name="q"]').value = "alp"));
  expect(words("li.site .plate-name")).toEqual(["alpha"]);
});

test("the sample slot on Settings says the limit that is being typed", async () => {
  await show("settings", { bar, value: "5", maxBytes: 5 * MB });
  const hint = () => find(".slot .hint").textContent;
  expect(hint()).toBe("One .html file, up to 5 MB.");
  await type("#max", "8");
  expect(hint()).toBe("One .html file, up to 8 MB.");
  await type("#max", "999");
  expect(hint()).toBe("One .html file, up to 5 MB.");
});

// Here, and not in a file of its own: React stays bound to the first stand-in browser it was loaded in.
test("a page component that throws as the script starts leaves the server's markup and its forms", async () => {
  // Props the component cannot use: no list of sites.
  const data = JSON.stringify({ page: "board", props: { ...board, sites: null } });
  const server = renderToString(createElement(pages.board.view as ComponentType<object>, board));
  document.body.innerHTML = `<div id="root">${server}</div><script type="application/json" id="page-data">${data}</script>`;
  const box = find("#root");
  const before = box.innerHTML;
  const forms = () => [...box.querySelectorAll("form")].map((f) => f.getAttribute("action"));
  expect(forms()).toEqual(["/logout", "/"]);

  const errors = spyOn(console, "error").mockImplementation(() => {});
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: false });
  try {
    await import("../../src/ui/client");
    await new Promise((done) => setTimeout(done, 100));
    // Once: so React did start on the page, and failed.
    expect(errors).toHaveBeenCalledTimes(1);
    expect(forms()).toEqual(["/logout", "/"]);
    expect(box.innerHTML).toBe(before);
  } finally {
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
    errors.mockRestore();
  }
});
