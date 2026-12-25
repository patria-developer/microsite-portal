/** The width a plate is set in, from 1 for a short name to 4 for a long one, which is set narrowest. */
export function fit(name: string): 1 | 2 | 3 | 4 {
  if (name.length <= 12) return 1;
  if (name.length <= 24) return 2;
  return name.length <= 40 ? 3 : 4;
}
