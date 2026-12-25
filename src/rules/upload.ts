export const MB = 1048576;
export const DEFAULT_MAX_UPLOAD_BYTES = 5 * MB;
export const HARD_MAX_UPLOAD_BYTES = 50 * MB;

export type UploadProblem = "missing" | "not-html-name" | "empty" | "too-large" | "not-utf8" | "binary" | "not-html";
export type UploadCheck = { ok: true } | { ok: false; code: UploadProblem; message: string };

export function formatBytes(n: number): string {
  if (n >= MB) return `${n % MB === 0 ? n / MB : (n / MB).toFixed(1)} MB`;
  if (n >= 1024) return `${Math.round(n / 1024)} KB`;
  return `${n} bytes`;
}

export function tooLargeMessage(maxBytes: number): string {
  // At the highest limit there is nothing to ask the owner for.
  const raise = maxBytes < HARD_MAX_UPLOAD_BYTES ? ", or ask the portal owner to raise the limit in Settings" : "";
  return `This file is larger than the limit of ${formatBytes(maxBytes)}. Make it smaller, for example by linking large images from a public URL${raise}.`;
}

/** A form takes one file; said when several are dropped on it at once. */
export const ONE_FILE_MESSAGE = "Drop one file at a time.";

const refuse = (code: UploadProblem, message: string): UploadCheck => ({ ok: false, code, message });

/** What can be told from the name and the size alone, so that a browser can say it without reading the file. */
export function checkChosenFile(file: { name: string; size: number } | null, limits: { maxBytes: number }): UploadCheck {
  // A browser sends a nameless, empty part when nothing was chosen.
  if (!file || !file.name) return refuse("missing", "Choose an HTML file to upload.");
  if (!/\.html?$/i.test(file.name)) return refuse("not-html-name", `Upload one .html file. “${file.name}” is not an .html file.`);
  if (file.size === 0) return refuse("empty", "This file is empty. Export the page again and upload it.");
  if (file.size > limits.maxBytes) return refuse("too-large", tooLargeMessage(limits.maxBytes));
  return { ok: true };
}

export function checkUpload(file: { name: string; bytes: Uint8Array } | null, limits: { maxBytes: number }): UploadCheck {
  const chosen = checkChosenFile(file && { name: file.name, size: file.bytes.length }, limits);
  if (!chosen.ok) return chosen;
  const { bytes } = file!;

  const notUtf8 = () => refuse("not-utf8", "This file is not saved as UTF-8 text. Save it as UTF-8 and upload it again.");
  if ((bytes[0] === 0xff && bytes[1] === 0xfe) || (bytes[0] === 0xfe && bytes[1] === 0xff)) return notUtf8();
  // Before the UTF-8 check, so a renamed ZIP or image is not told to change its encoding.
  if (bytes.includes(0)) return refuse("binary", "This does not look like an HTML file. Upload the .html file your tool exported.");
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return notUtf8();
  }
  if (!/<!doctype html|<html/i.test(text)) {
    return refuse("not-html", "This file has no <html> element or <!doctype html> line. Upload a complete HTML page.");
  }
  return { ok: true };
}

export function parseLimitMb(input: string): { ok: true; bytes: number } | { ok: false; message: string } {
  const text = input.trim();
  const mb = /^[0-9]+$/.test(text) ? Number(text) : 0;
  const max = HARD_MAX_UPLOAD_BYTES / MB;
  if (mb < 1 || mb > max) return { ok: false, message: `The limit must be a whole number from 1 to ${max} MB.` };
  return { ok: true, bytes: mb * MB };
}
