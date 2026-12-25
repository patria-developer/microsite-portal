const MAX_FAILURES = 10;
const WINDOW_SECONDS = 15 * 60;

export type Attempt = { ok: true; giveBack: () => void } | { ok: false; message: string };

/** Failed password checks per client address, counted from the first one. Kept in memory. */
export class SignInLimit {
  private readonly failures = new Map<string, { first: number; count: number }>();

  /** Counts the attempt at once, before any hashing; give it back only when the password was right. */
  take(address: string, now: number): Attempt {
    // Entries are in the order of their first failure, so the old ones are at the front.
    for (const [key, entry] of this.failures) {
      if (now < entry.first + WINDOW_SECONDS) break;
      this.failures.delete(key);
    }
    const entry = this.failures.get(address) ?? { first: now, count: 0 };
    if (entry.count >= MAX_FAILURES) {
      const minutes = Math.ceil((entry.first + WINDOW_SECONDS - now) / 60);
      return { ok: false, message: `Too many failed sign-ins. Try again in ${minutes} ${minutes === 1 ? "minute" : "minutes"}.` };
    }
    entry.count++;
    this.failures.set(address, entry);
    return {
      ok: true,
      giveBack: () => {
        if (--entry.count === 0 && this.failures.get(address) === entry) this.failures.delete(address);
      },
    };
  }
}
