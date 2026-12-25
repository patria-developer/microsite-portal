import { expect, test } from "bun:test";
import { readForm } from "../../src/http/form";

test("past its limit the reader takes the rest of the body and throws it away, so the sender gets the answer", async () => {
  let left = 20;
  let cancelled = false;
  const body = new ReadableStream<Uint8Array>({
    pull(controller) {
      if (left-- > 0) controller.enqueue(new Uint8Array(1024));
      else controller.close();
    },
    cancel() {
      cancelled = true;
    },
  });
  const result = await readForm(new Request("http://x.invalid/", { method: "POST", body }), 4096);
  expect(result).toEqual({ ok: false, reason: "too-large" });
  expect([left < 0, cancelled]).toEqual([true, false]);
});
