/**
 * The `[skills]` rows of `.codex/config.toml`, one per installed skill.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { $RepoCliId } from "@beep/identity/packages";
import { decodeTomlTextWith } from "@beep/repo-cli-kit/schema/TextCodec";
import { A, O, Str } from "@beep/utils";
import * as Effect from "effect/Effect";
import * as Equal from "effect/Equal";
import { dual } from "effect/Function";
import * as HashSet from "effect/HashSet";
import * as R from "effect/Record";
import * as Result from "effect/Result";
import * as S from "effect/Schema";
import { SkillsCommandError } from "./Skills.errors.ts";

const $I = $RepoCliId.create("commands/Skills/CodexSkillsConfig");

const encodeUnknownJsonResult = S.encodeUnknownResult(S.fromJsonString(S.Unknown));

class CodexSkillEntry extends S.Opaque<CodexSkillEntry, { readonly brand: unique symbol }>()(
  S.Struct({
    name: S.String,
    enabled: S.Boolean,
  }).pipe(
    $I.annoteSchema("CodexSkillEntry", {
      title: "Codex Skill Entry",
      description: "Minimal Codex skill entry read by the skills check.",
    })
  )
) {}

class CodexSkillsSection extends S.Opaque<CodexSkillsSection, { readonly brand: unique symbol }>()(
  S.Struct({
    include_instructions: S.Boolean,
    config: S.Array(CodexSkillEntry),
  }).pipe(
    $I.annoteSchema("CodexSkillsSection", {
      title: "Codex Skills Section",
      description: "The .codex/config.toml skills table kept by `beep skills check --write`.",
    })
  )
) {}

class CodexSkillsConfig extends S.Opaque<CodexSkillsConfig, { readonly brand: unique symbol }>()(
  S.Struct({
    skills: CodexSkillsSection,
  }).pipe(
    $I.annoteSchema("CodexSkillsConfig", {
      title: "Codex Skills Config",
      description: "Minimal .codex/config.toml shape required by the skills check.",
    })
  )
) {}

/**
 * Decodes the `[skills]` table from Codex config text, failing on invalid TOML or a missing table.
 *
 * **Example** (Read back the rendered rows)
 *
 * ```ts import.meta.vitest name="Read back the rendered rows"
 * import { decodeCodexSkillsConfig, renderCodexConfigWithSkills } from "@beep/repo-cli/commands/Skills"
 * import * as Effect from "effect/Effect"
 *
 * const config = Effect.runSync(decodeCodexSkillsConfig(renderCodexConfigWithSkills("", ["improve"])))
 * config.skills.config[0]?.name // => "improve"
 * ```
 *
 * @category decoding
 * @since 0.0.0
 */
export const decodeCodexSkillsConfig = decodeTomlTextWith(S.decodeUnknownEffect(CodexSkillsConfig));

const tomlString = (value: string): string => Result.getOrThrow(encodeUnknownJsonResult(value));

const renderSkillsBlock = (names: ReadonlyArray<string>): string =>
  A.join(
    [
      "[skills]",
      "  include_instructions = true",
      ...A.flatMap(names, (name) => ["  [[skills.config]]", `    name = ${tomlString(name)}`, "    enabled = true"]),
      "",
    ],
    "\n"
  );

const SKILLS_HEADER = /^\s*\[\s*skills\s*\]\s*(?:#.*)?$/;
const SKILL_ROW_HEADER = /^\s*\[\[\s*skills\s*\.\s*config\s*\]\]\s*(?:#.*)?$/;

const renderEnabledSkillRow = (row: ReadonlyArray<string>): ReadonlyArray<string> => {
  const rendered = A.map(row, Str.replace(/^(\s*enabled\s*=\s*)(?:true|false)/, "$1true"));
  return A.some(row, (entry) => /^\s*enabled\s*=/.test(entry)) ? rendered : A.append(rendered, "    enabled = true");
};

/**
 * Render `.codex/config.toml` with skills sourced from `.claude/skills`.
 *
 * **Details**
 *
 * Owns `include_instructions` and the generated rows. Every other key and
 * subtable of `[skills]`, and a row with fields this command does not know,
 * stays as its owner wrote it.
 *
 * **Example** (Render managed Codex skills configuration)
 *
 * ```ts import.meta.vitest name="Render managed Codex skills configuration"
 * import { renderCodexConfigWithSkills } from "@beep/repo-cli/commands/Skills"
 *
 * const rendered = renderCodexConfigWithSkills("", ["grill-me"])
 * rendered.includes("[skills]") // => true
 * ```
 *
 * @param configText - Existing Codex config text.
 * @param names - Skill names to render into the managed skills table.
 * @returns Codex config text with the managed skills table replaced or appended.
 * @category commands
 * @since 0.0.0
 */
export const renderCodexConfigWithSkills: {
  (configText: string, names: ReadonlyArray<string>): string;
  (names: ReadonlyArray<string>): (configText: string) => string;
} = dual(2, (configText: string, names: ReadonlyArray<string>): string => {
  const lines = Str.split(configText, "\n");
  const start = A.findFirstIndex(lines, (line) => SKILLS_HEADER.test(line));
  const skillsBlock = renderSkillsBlock(names);

  if (O.isNone(start)) {
    const trimmed = Str.trimEnd(configText);
    return `${trimmed}\n\n${skillsBlock}`;
  }

  const parentEndRelative = A.findFirstIndex(A.drop(lines, start.value + 1), (line) => /^\s*\[/.test(line));
  const parentEnd = O.match(parentEndRelative, {
    onNone: () => lines.length,
    onSome: (index) => start.value + 1 + index,
  });
  const parentLines = A.filter(
    A.slice(lines, { start: start.value + 1, end: parentEnd }),
    (line) => !/^\s*include_instructions\s*=/.test(line)
  );
  const remainder = A.drop(lines, parentEnd);
  let kept: ReadonlyArray<string> = [];
  let seen = HashSet.empty<string>();
  let cursor = 0;
  let inManagedBlock = true;
  for (let line = remainder[cursor]; line !== undefined; line = remainder[cursor]) {
    if (!SKILL_ROW_HEADER.test(line)) {
      if (/^\s*\[/.test(line)) inManagedBlock = false;
      kept = A.append(kept, line);
      cursor += 1;
      continue;
    }
    const next = A.findFirstIndex(A.drop(remainder, cursor + 1), (entry) => /^\s*\[/.test(entry));
    const end = O.match(next, { onNone: () => remainder.length, onSome: (index) => cursor + 1 + index });
    const row = A.slice(remainder, { start: cursor, end });
    const name = O.flatMap(
      A.findFirst(row, (entry) => /^\s*name\s*=/.test(entry)),
      (entry) =>
        O.flatMap(O.fromNullishOr(/^\s*name\s*=\s*["']([^"']*)["']/.exec(entry)), (match) =>
          O.fromUndefinedOr(match[1])
        )
    );
    const unknown = A.some(A.drop(row, 1), (entry) => !/^\s*(?:(?:name|enabled)\s*=|#|$)/.test(entry));
    const nextHeader = O.getOrElse(A.get(remainder, end), () => "");
    const hasNested = /^\s*\[skills\.config\./.test(nextHeader);
    const managed = O.filter(name, (value) => A.contains(names, value));
    const rendered = O.match(managed, {
      onSome: (value) => {
        seen = HashSet.add(seen, value);
        return renderEnabledSkillRow(row);
      },
      onNone: () => (!inManagedBlock || unknown || hasNested || O.isNone(name) ? row : []),
    });
    kept = A.appendAll(kept, rendered);
    cursor = end;
  }
  const missing = A.filter(names, (name) => !HashSet.has(seen, name));
  return A.join(
    [
      ...A.take(lines, start.value + 1),
      "  include_instructions = true",
      ...parentLines,
      ...(A.isReadonlyArrayEmpty(missing) ? [] : A.drop(Str.split(renderSkillsBlock(missing), "\n"), 2)),
      ...kept,
    ],
    "\n"
  );
});

const Settings = S.Record(S.String, S.Unknown).pipe(
  $I.annoteSchema("Settings", {
    description: "Settings of a Codex config table that this command only carries along.",
  })
);

const CodexSettings = S.StructWithRest(
  S.Struct({
    skills: S.optionalKey(S.StructWithRest(S.Struct({ config: S.optionalKey(S.Array(Settings)) }), [Settings])),
  }),
  [Settings]
).pipe(
  $I.annoteSchema("CodexSettings", {
    description:
      "A whole .codex/config.toml, with the skill rows this command writes told apart from the owner's settings.",
  })
);

const decodeCodexSettings = decodeTomlTextWith(S.decodeUnknownEffect(CodexSettings));

const ownerSettings = ({ skills = {}, ...rest }: typeof CodexSettings.Type) => {
  const { config = [], include_instructions: _, ...others } = skills;
  const rows = A.map(config, R.remove("enabled"));
  return { rest, others, rows: A.filter(rows, (row) => R.size(row) > 1) };
};

/**
 * Renders the Codex settings and proves that every value of their owner survives.
 *
 * **When to use**
 *
 * Use to renew `.codex/config.toml`: the rows are edited as text, so that comments stay, and text
 * alone cannot tell a setting from a line inside a multi-line string.
 *
 * **Details**
 *
 * Both texts are decoded. Everything except `include_instructions`, `enabled` and rows that hold
 * nothing but a name must read the same before and after.
 *
 * **Example** (Refuse to change a note)
 *
 * ```ts import.meta.vitest name="Refuse to change a note"
 * import { renewCodexConfig } from "@beep/repo-cli/commands/Skills"
 * import * as Effect from "effect/Effect"
 *
 * const row = "[[skills.config]]\nname = 'improve'\nnote = '''\nenabled = false\n'''"
 * const error = await Effect.runPromise(Effect.flip(renewCodexConfig(`[skills]\n${row}`, ["improve"])))
 * error._tag // => "SkillsCommandError"
 * ```
 *
 * @param configText - Existing Codex config text.
 * @param names - Installed skill names, each enabled by one row.
 * @returns The renewed text, or a failure when the text is not valid or a value of its owner would change.
 * @category commands
 * @since 0.0.0
 */
export const renewCodexConfig = Effect.fn("Skills.renewCodexConfig")(function* (
  configText: string,
  names: ReadonlyArray<string>
): Effect.fn.Return<string, SkillsCommandError> {
  const invalid = SkillsCommandError.mapError(".codex/config.toml is invalid.");
  const rendered = renderCodexConfigWithSkills(configText, names);
  const before = yield* decodeCodexSettings(configText).pipe(invalid);
  const after = yield* decodeCodexSettings(rendered).pipe(invalid);
  if (!Equal.equals(ownerSettings(before), ownerSettings(after))) {
    return yield* SkillsCommandError.make({
      message:
        "Renewing .codex/config.toml would change a setting that is not a skill row, so nothing was written. Look for a multi-line string that holds a line like `enabled = false` or `[skills]`.",
    });
  }
  yield* decodeCodexSkillsConfig(rendered).pipe(invalid);
  return rendered;
});
