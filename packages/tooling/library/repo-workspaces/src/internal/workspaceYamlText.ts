import { YamlDocument } from "@beep/yaml/YamlDocument";
import { YamlMap, YamlPair, YamlScalar } from "@beep/yaml/YamlNode";
import * as A from "effect/Array";
import * as Effect from "effect/Effect";
import * as Match from "effect/Match";
import * as P from "effect/Predicate";
import * as R from "effect/Record";
import type { ScalarStyle } from "@beep/yaml/YamlNode";

type WorkspaceYamlValue = number | string | Readonly<Record<string, string>>;

const scalar = (value: number | string, style: ScalarStyle): YamlScalar =>
  YamlScalar.make({ value, style, offset: 0, length: 0 });

const quoted = (value: string): YamlScalar => scalar(value, "double-quoted");

const quotedMap = (record: Readonly<Record<string, string>>): YamlMap => {
  const items = A.map(R.toEntries(record), ([key, value]) => YamlPair.make({ key: quoted(key), value: quoted(value) }));
  return YamlMap.make({ items, style: A.isReadonlyArrayNonEmpty(items) ? "block" : "flow", offset: 0, length: 0 });
};

const valueNode = Match.type<WorkspaceYamlValue>().pipe(
  Match.when(P.isNumber, (value) => scalar(value, "plain")),
  Match.when(P.isString, quoted),
  Match.orElse(quotedMap)
);

/**
 * Write a generated `pnpm-workspace.yaml` through the `@beep/yaml` engine.
 *
 * **Details**
 *
 * Top-level keys are plain; every string scalar below them is double-quoted,
 * so no declared text can change the document's structure. An empty map is
 * written `{}`. The document holds no aliases, so the stringifier's only
 * failure (a circular reference) cannot occur and is a defect.
 *
 * **Example** (Write a settings-only workspace file)
 *
 * ```ts
 * import { workspaceYamlText } from "@beep/repo-workspaces/internal/workspaceYamlText"
 * import * as Effect from "effect/Effect"
 *
 * const text = Effect.runSync(workspaceYamlText([["minimumReleaseAge", 0], ["overrides", {}]]))
 * console.log(text) // minimumReleaseAge: 0\noverrides: {}\n
 * ```
 *
 * @param entries - Top-level keys in output order with their values.
 * @returns The YAML text, ending with a newline.
 * @category formatting
 * @since 0.0.0
 */
export const workspaceYamlText = Effect.fn("RepoWorkspaces.workspaceYamlText")(function* (
  entries: ReadonlyArray<readonly [string, WorkspaceYamlValue]>
) {
  const contents = YamlMap.make({
    items: A.map(entries, ([key, value]) => YamlPair.make({ key: scalar(key, "plain"), value: valueNode(value) })),
    style: "block",
    offset: 0,
    length: 0,
  });
  return yield* YamlDocument.make({ contents, errors: [], warnings: [], directives: [] })
    .stringify()
    .pipe(Effect.orDie);
});
