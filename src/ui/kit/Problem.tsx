/**
 * What was wrong and how to fix it. "live" is for one that appears while the person types, "warning" for
 * one that does not stop the form from being sent.
 */
export function Problem({ message, live, warning, id }: { message: string | undefined | null; live?: boolean; warning?: boolean; id?: string }) {
  if (!message) return null;
  return (
    <p className={warning ? "problem warning" : "problem"} id={id} role={live ? undefined : "alert"} aria-live={live ? "polite" : undefined}>
      {message}
    </p>
  );
}
