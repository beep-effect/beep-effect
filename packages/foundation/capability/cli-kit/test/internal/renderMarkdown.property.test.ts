import { Doc } from "@beep/cli-kit/Doc";
import { renderMarkdown } from "@beep/cli-kit/internal/renderMarkdown";
import { Render } from "@beep/cli-kit/Render";
import { fcRuns } from "@beep/test-runner/FastCheckRuns";
import { assert, it } from "@effect/vitest";
import * as Arbitrary from "effect/Arbitrary";
import * as A from "effect/Array";
import * as Effect from "effect/Effect";
import * as S from "effect/Schema";
import { fromMarkdown } from "mdast-util-from-markdown";
import { toMarkdown } from "mdast-util-to-markdown";

const runs = { arbitrary: fcRuns(100) };
const text = S.Literals(["x", "*", "_", "[", "]", "<", ">", "&", "|", "`", "\\", "#", "-", "+", "=", " "]).pipe(
  S.Array,
  Arbitrary.schema,
  Arbitrary.map(A.join(""))
);
const ctx = Render.contextOf({ audience: "agent" });
it.effect.prop(
  "Markdown formatter: escaping preserves reader text, and rendering recovered text is idempotent",
  [text],
  ([value]) =>
    Effect.sync(() => {
      const input = `prefix ${value} suffix`;
      const once = renderMarkdown([Doc.paragraph(input)], ctx);
      const parsed = fromMarkdown(once);
      const recovered = A.join(
        A.flatMap(parsed.children, (node) =>
          node.type === "paragraph"
            ? A.flatMap(node.children, (inline) => (inline.type === "text" ? [inline.value] : []))
            : []
        ),
        ""
      );
      assert.strictEqual(recovered, input);
      assert.strictEqual(renderMarkdown([Doc.paragraph(recovered)], ctx), once);
      const stringify1 = toMarkdown(parsed);
      const reparse = fromMarkdown(stringify1);
      const roundtrip = A.join(
        A.flatMap(reparse.children, (node) =>
          node.type === "paragraph"
            ? A.flatMap(node.children, (inline) => (inline.type === "text" ? [inline.value] : []))
            : []
        ),
        ""
      );
      assert.strictEqual(roundtrip, recovered);
    }),
  runs
);
it.effect.prop(
  "Markdown verbatim fences preserve whitespace, backticks and indentation byte for byte",
  [text],
  ([value]) =>
    Effect.sync(() => {
      const input = `  prefix ${value} suffix  `;
      const once = renderMarkdown([Doc.verbatim(input, { indent: 2 })], ctx);
      const parsed = fromMarkdown(once);
      const recovered = A.join(
        A.flatMap(parsed.children, (node) => (node.type === "code" ? [`${node.value}\n`] : [])),
        ""
      );
      assert.strictEqual(recovered, `  ${input}\n`);
      assert.strictEqual(renderMarkdown([Doc.verbatim(recovered)], ctx), once);
    }),
  runs
);
