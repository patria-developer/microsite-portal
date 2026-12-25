import type { ComponentProps, ReactNode } from "react";

/** A row of filters: a form that puts its values in the address. */
export function Filters({ children, ...form }: ComponentProps<"form">) {
  return (
    <form method="get" {...form} className="filters">
      {children}
    </form>
  );
}

/** A filter's text box. Its label is also what it shows while empty. */
export function FilterText({ label, ...input }: ComponentProps<"input"> & { label: string }) {
  return <input {...input} type="search" name="q" className="input" placeholder={label} aria-label={label} />;
}

export function FilterSelect({ label, choices, ...select }: ComponentProps<"select"> & { label: string; choices: readonly (readonly [string, string])[]; children?: ReactNode }) {
  return (
    <select {...select} className="select" aria-label={label}>
      {choices.map(([value, words]) => (
        <option key={value} value={value}>
          {words}
        </option>
      ))}
    </select>
  );
}
