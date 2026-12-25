export const MAX_EMAIL_LENGTH = 254;
const MIN_PASSWORD = 10;
const MAX_PASSWORD = 200;

export function checkEmail(input: string): { ok: true; email: string } | { ok: false; message: string } {
  const email = input.trim();
  if (email.length > MAX_EMAIL_LENGTH || !/^[^\s@]+@[^\s@]+$/.test(email)) {
    return { ok: false, message: "Enter a valid email address." };
  }
  return { ok: true, email };
}

export function checkPassword(input: string): { ok: true } | { ok: false; message: string } {
  const length = [...input].length;
  if (length < MIN_PASSWORD || length > MAX_PASSWORD) {
    return { ok: false, message: `Use a password of ${MIN_PASSWORD} to ${MAX_PASSWORD} characters.` };
  }
  return { ok: true };
}
