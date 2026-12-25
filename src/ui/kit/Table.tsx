import type { ReactNode } from "react";

/** A table that scrolls on its own when it is too wide. On a phone each row becomes a block. */
export function Table({ headings, children }: { headings: string[]; children: ReactNode }) {
  return (
    <div className="scroll">
      <table className="table">
        <thead>
          <tr>
            {headings.map((heading, i) => (
              <th key={i}>{heading}</th>
            ))}
          </tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  );
}

/** A row that names what the rows under it have in common. */
export function GroupRow({ columns, label }: { columns: number; label: string }) {
  return (
    <tr className="day">
      <td colSpan={columns}>{label}</td>
    </tr>
  );
}

/** An address, a name or a title in a cell: it wraps once it is long. Nothing leaves the cell empty. */
export function Long({ text }: { text: string | null }) {
  return text ? <span className="long">{text}</span> : null;
}
