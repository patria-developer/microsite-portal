import type { BarData } from "../kit/Bar";
import { Page, Shell } from "../kit/Shell";

export type MessageProps = { bar: BarData | null; title: string; message: string };

export function Message({ bar, title, message }: MessageProps) {
  return (
    <Shell bar={bar}>
      <Page title={title}>
        <p className="t-page message">{message}</p>
        <p>
          <a href="/">Back to the portal</a>
        </p>
      </Page>
    </Shell>
  );
}
