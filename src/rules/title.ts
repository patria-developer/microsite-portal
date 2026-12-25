const MAX_TITLE = 100;

export function checkTitle(input: string): { ok: true; title: string } | { ok: false; message: string } {
  const title = input.trim();
  if (!title || [...title].length > MAX_TITLE) return { ok: false, message: `Enter a title of 1 to ${MAX_TITLE} characters.` };
  return { ok: true, title };
}
