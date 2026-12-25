export const SMALL_FORM_BYTES = 64 * 1024;

export type FormResult = { ok: true; form: FormData } | { ok: false; reason: "too-large" | "unreadable" };

/** The only place that reads a request body. */
export async function readForm(req: Request, maxBytes: number): Promise<FormResult> {
  let chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for await (const chunk of req.body ?? []) {
      size += chunk.byteLength;
      // Past the limit the rest is read and thrown away: cutting the connection would lose the answer.
      if (size > maxBytes) chunks = [];
      else chunks.push(chunk);
    }
    if (size > maxBytes) return { ok: false, reason: "too-large" };
    const type = req.headers.get("content-type") ?? "";
    const form = await new Response(new Blob(chunks as BlobPart[]), { headers: { "content-type": type } }).formData();
    return { ok: true, form: form as FormData };
  } catch {
    return { ok: false, reason: "unreadable" };
  }
}
