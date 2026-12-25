import { expect, test } from "bun:test";
import { html } from "../../src/views/html";

test("every value is escaped, markup made by the tag is not", () => {
  const typed = `<a b="c" d='e'>&`;
  expect(html`<p title="${typed}">${[typed, html`<br>`]}${false}${null}${undefined}${0}</p>`.text).toBe(
    '<p title="&lt;a b=&quot;c&quot; d=&#39;e&#39;&gt;&amp;">&lt;a b=&quot;c&quot; d=&#39;e&#39;&gt;&amp;<br>0</p>',
  );
});
