import type { SiteState } from "../../rules/state";
import type { BarData } from "../kit/Bar";
import { Button, ButtonLink } from "../kit/Button";
import { Form } from "../kit/Form";
import { Log, type LogEntry } from "../kit/Log";
import { CopyText, Notice } from "../kit/Notice";
import { HeroPlate, Plate } from "../kit/Plate";
import { Shell } from "../kit/Shell";
import { Columns, Part, SideHead, Split } from "../kit/SiteLayout";
import { Slot, SlotProblem, useVerdict } from "../kit/Slot";
import { State } from "../kit/State";
import { Time } from "../kit/Time";
import { VersionRow, Versions, type Version } from "../kit/VersionRow";
import { CHOOSE_AGAIN } from "../words";

export type SiteProps = {
  bar: BarData;
  domain: string;
  site: { id: number; name: string; title: string; state: SiteState; liveNumber: number | null; url: string | null };
  sites: { id: number; name: string; state: SiteState }[];
  versions: Version[];
  activity: LogEntry[];
  may: { create: boolean; preview: boolean; publish: boolean; offline: boolean; delete: boolean };
  /** The upload limit, or null for a person who may not upload. */
  maxBytes: number | null;
  fileError?: string;
  preview?: { url: string; expiresAt: number; number: number };
};

export function SitePage({ bar, domain, site, sites, versions, activity, may, maxBytes, fileError, preview }: SiteProps) {
  const file = useVerdict(fileError);
  const base = `/sites/${site.id}`;
  const offline = site.state === "offline";

  const side = (
    <>
      <SideHead
        title="Sites"
        action={
          may.create && (
            <ButtonLink small href="/sites/new">
              New site
            </ButtonLink>
          )
        }
      />
      {sites.map((s) => (
        <Plate key={s.id} name={s.name} domain={domain} state={s.state} href={`/sites/${s.id}`} current={s.id === site.id} />
      ))}
    </>
  );

  return (
    <Shell bar={bar} current="sites">
      <Split side={side}>
        <HeroPlate name={site.name} domain={domain} state={site.state} named heading>
          <div>
            <div className="t-part">{site.title}</div>
            <State state={site.state} liveNumber={site.liveNumber} />
          </div>
          <div className="actions">
            {site.url && (
              <ButtonLink kind="solid" href={site.url} target="_blank" rel="noopener noreferrer">
                Open site
              </ButtonLink>
            )}
            {may.offline && (
              <Form action={`${base}/${offline ? "online" : "offline"}`}>
                <Button busy="Saving">{offline ? "Put online" : "Take offline"}</Button>
              </Form>
            )}
            {may.delete && <ButtonLink href={`${base}/delete`}>Delete</ButtonLink>}
          </div>
        </HeroPlate>
        {file.verdict && (
          <div className="stack">
            <SlotProblem id="file" verdict={file.verdict} />
            {fileError && file.untouched && <p className="hint">{CHOOSE_AGAIN}</p>}
          </div>
        )}
        <Columns>
          <Part title="Versions">
            {maxBytes !== null && (
              <Form action={`${base}/versions`} encType="multipart/form-data">
                <Slot id="file" next={(versions[0]?.number ?? 0) + 1} label="Drop the next version here" maxBytes={maxBytes} verdict={file.verdict} onVerdict={file.say}>
                  <Button kind="primary" busy="Uploading">
                    Upload
                  </Button>
                </Slot>
              </Form>
            )}
            {preview && (
              <Notice>
                <label className="label" htmlFor="preview-link">
                  {`Preview link for v${preview.number}, works until `}
                  <Time at={preview.expiresAt} ahead />
                </label>
                <CopyText id="preview-link" value={preview.url} />
                <ButtonLink small href={preview.url} target="_blank" rel="noopener noreferrer">
                  Open preview
                </ButtonLink>
              </Notice>
            )}
            <Versions>
              {versions.map((v) => (
                <VersionRow key={v.id} version={v} preview={may.preview} publish={may.publish} to={{ preview: `${base}/versions/${v.id}/preview-link`, publish: `${base}/versions/${v.id}/publish` }} />
              ))}
            </Versions>
          </Part>
          <Part title="Recent activity">
            <Log entries={activity} />
            <a href={`/activity?${new URLSearchParams({ q: site.name })}`}>All activity</a>
          </Part>
        </Columns>
      </Split>
    </Shell>
  );
}
