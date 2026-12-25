import { describe, expect, test } from "bun:test";
import { SignInLimit, type Attempt } from "../../src/admin/signInLimit";

const fail = (limit: SignInLimit, n: number, now: number, address = "a") => {
  for (let i = 0; i < n; i++) expect(limit.take(address, now).ok).toBe(true);
};
const message = (a: Attempt) => (a.ok ? "allowed" : a.message);

describe("SignInLimit", () => {
  test("blocks after ten failures until 15 minutes after the first, and says how long", () => {
    const limit = new SignInLimit();
    fail(limit, 1, 1000);
    fail(limit, 9, 1500);
    expect(message(limit.take("a", 1500))).toBe("Too many failed sign-ins. Try again in 7 minutes.");
    expect(message(limit.take("a", 1000 + 899))).toBe("Too many failed sign-ins. Try again in 1 minute.");
    expect(limit.take("a", 1000 + 900).ok).toBe(true);
  });

  test("addresses are counted apart", () => {
    const limit = new SignInLimit();
    fail(limit, 10, 0);
    expect(limit.take("b", 0).ok).toBe(true);
  });

  test("an attempt given back does not count, and does not start the 15 minutes", () => {
    const limit = new SignInLimit();
    const first = limit.take("a", 0);
    if (first.ok) first.giveBack();
    fail(limit, 10, 600);
    expect(message(limit.take("a", 901))).toBe("Too many failed sign-ins. Try again in 10 minutes.");
  });
});

test("old entries of other addresses are dropped as new ones arrive", () => {
  const limit = new SignInLimit();
  const size = () => (limit as unknown as { failures: Map<string, unknown> }).failures.size;
  limit.take("a", 0);
  limit.take("b", 1);
  expect(size()).toBe(2);
  limit.take("c", 901);
  expect(size()).toBe(1);
});
