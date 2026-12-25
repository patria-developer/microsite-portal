// The rules the pages share between the server and the browser.
import { describe, expect, test } from "bun:test";
import { shownSites } from "../../src/rules/siteFilter";
import { waitingNumber } from "../../src/rules/state";
import { nameFromTitle } from "../../src/rules/subdomain";
import { dateTimeWords, timeWords } from "../../src/rules/timeWords";
import { checkChosenFile, checkUpload } from "../../src/rules/upload";
import { fit } from "../../src/ui/kit/fit";

test("the filter looks in the name and the title, in any case, and at the state", () => {
  const sites = [
    { id: 1, name: "alpha", title: "Spring Sale", state: "live" as const, changedAt: 20 },
    { id: 2, name: "beta", title: "Menu", state: "offline" as const, changedAt: 10 },
  ];
  const names = (q: string, state: "" | "live" | "offline") => shownSites(sites, { q, state, sort: "name" }).map((s) => s.name);
  expect(names("", "")).toEqual(["alpha", "beta"]);
  expect(names("  sALE ", "")).toEqual(["alpha"]);
  expect(names("BET", "")).toEqual(["beta"]);
  expect(names("", "offline")).toEqual(["beta"]);
  expect(names("sale", "offline")).toEqual([]);
});

test("the order is by name, or with the last changed first", () => {
  const site = (id: number, name: string, changedAt: number | null) => ({ id, name, title: name, state: "live" as const, changedAt });
  const sites = [site(1, "charlie", 30), site(2, "alpha", 10), site(3, "bravo", 30), site(4, "delta", null)];
  const ids = (sort: "changed" | "name") => shownSites(sites, { q: "", state: "", sort }).map((s) => s.id);
  expect(ids("name")).toEqual([2, 3, 1, 4]);
  // A time that is not a number first; of two equal times the newer site.
  expect(ids("changed")).toEqual([4, 3, 1, 2]);
  expect(sites.map((s) => s.id)).toEqual([1, 2, 3, 4]);
});

test("only a newest version that was never live waits", () => {
  const newest = { id: 2, number: 2, publishedAt: null as number | null };
  expect(waitingNumber(newest, 1)).toBe(2);
  expect(waitingNumber(newest, null)).toBe(2);
  expect(waitingNumber(newest, 2)).toBeNull();
  expect(waitingNumber({ ...newest, publishedAt: 5 }, 1)).toBeNull();
});

test("a title that is refused names nothing", () => {
  const free = () => false;
  expect(nameFromTitle("  Campus Festival ", free)).toBe("campus-festival");
  expect(nameFromTitle("a".repeat(101), free)).toBe("site");
});

describe("a time in words", () => {
  // Local times, so the days are the days of the machine that runs this.
  const at = (month: number, day: number, hour: number, minute = 0, year = 2030) => new Date(year, month, day, hour, minute).getTime() / 1000;
  const now = at(5, 15, 12);
  test.each([
    [now, "just now"],
    [now + 3600, "just now"],
    [now - 59, "just now"],
    [now - 60, "1 minute ago"],
    [now - 180, "3 minutes ago"],
    [at(5, 15, 10), "2 hours ago"],
    [at(5, 14, 23), "yesterday"],
    [at(5, 14, 0), "yesterday"],
    [at(5, 12, 9), "12 Jun"],
    [at(11, 12, 9, 0, 2029), "12 Dec 2029"],
  ])("%d reads %s", (then, words) => expect(timeWords(then, now)).toBe(words));
});

test("a time in full is the local date and time", () => {
  expect(dateTimeWords(new Date(2030, 8, 5, 4, 7).getTime() / 1000)).toBe("5 Sep 2030, 04:07");
});

test("the name and size checks say what the whole check says", () => {
  const limits = { maxBytes: 10 };
  for (const [name, size] of [["", 0], ["a.pdf", 3], ["a.html", 0], ["a.html", 11]] as const) {
    expect(checkChosenFile({ name, size }, limits)).toEqual(checkUpload({ name, bytes: new Uint8Array(size) }, limits));
  }
  // What is inside the file is left to the server.
  expect(checkChosenFile({ name: "a.HTM", size: 10 }, limits)).toEqual({ ok: true });
});

test("a longer name is set narrower", () => {
  expect([1, 12, 13, 24, 25, 40, 41, 63].map((n) => fit("a".repeat(n)))).toEqual([1, 1, 2, 2, 3, 3, 4, 4]);
});
