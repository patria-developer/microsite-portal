import type { BarData } from "../kit/Bar";
import { Button } from "../kit/Button";
import { Form } from "../kit/Form";
import { Page, Shell } from "../kit/Shell";

export type DeleteSiteProps = { bar: BarData; id: number; name: string; title: string };

export const deleteQuestion = (title: string) => `Delete ${title}?`;

export function DeleteSite({ bar, id, name, title }: DeleteSiteProps) {
  return (
    <Shell bar={bar} current="sites">
      <Page title={deleteQuestion(title)}>
        <p>{`This removes the site “${name}”, all its versions and their files. It cannot be undone.`}</p>
        <div className="actions">
          <Form action={`/sites/${id}/delete`}>
            <Button kind="stop" busy="Deleting">
              Delete site
            </Button>
          </Form>
          <a href={`/sites/${id}`}>Cancel</a>
        </div>
      </Page>
    </Shell>
  );
}
