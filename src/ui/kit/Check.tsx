import type { ComponentProps } from "react";

/** A box to tick. Its label is beside it. */
export function Check({ label, ...input }: ComponentProps<"input"> & { label: string }) {
  return (
    <label className="tick">
      <input {...input} type="checkbox" value="1" className="check" />
      {label}
    </label>
  );
}
