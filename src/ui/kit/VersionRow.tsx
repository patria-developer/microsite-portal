import type { ReactNode } from "react";
import type { VersionState } from "../../rules/state";
import { formatBytes } from "../../rules/upload";
import { Button } from "./Button";
import { Form } from "./Form";
import { Time, type Stamp } from "./Time";

export type Version = { id: number; number: number; fileName: string; sizeBytes: number; createdAt: Stamp; by: string; state: VersionState };

/** The state comes first; an earlier version is named by none. */
const STATE_PREFIX: Record<VersionState, string> = { live: "Live, ", draft: "Draft, ", earlier: "" };

/** One version. "to" is the address its two forms post under. */
export function VersionRow({ version, to, preview, publish }: { version: Version; to: { preview: string; publish: string }; preview: boolean; publish: boolean }) {
  return (
    <li className="version" data-live={version.state === "live" || undefined}>
      <div className="version-n">{`v${version.number}`}</div>
      <div>
        <div className="version-file">{version.fileName}</div>
        <div className="version-meta">
          {`${STATE_PREFIX[version.state]}${formatBytes(version.sizeBytes)}, uploaded `}
          <Time at={version.createdAt} />
          {` by ${version.by}`}
        </div>
      </div>
      <div className="actions">
        {preview && (
          <Form action={to.preview}>
            <Button small>Preview link</Button>
          </Form>
        )}
        {publish && version.state !== "live" && (
          <Form action={to.publish}>
            <Button small kind={version.state === "draft" ? "primary" : "plain"} busy="Publishing">
              {version.state === "earlier" ? "Restore" : "Publish"}
            </Button>
          </Form>
        )}
      </div>
    </li>
  );
}

export function Versions({ children }: { children: ReactNode }) {
  return <ol className="versions">{children}</ol>;
}
