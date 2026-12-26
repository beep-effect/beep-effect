/**
 * Finds dead relative links and unknown `bun run beep` commands in live documents.
 *
 * **Details**
 *
 * Live documents are `AGENTS.md`, `docs/`, `.patterns/`, `.claude/skills/` and the `README.md`,
 * `SPEC.md` and `PLAN.md` of every open goal. Dated records are history and stay unread. A vendored
 * skill is read for links only: its commands belong to its publisher.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { Git } from "@beep/git/Git";
import { $RepoCliId } from "@beep/identity/packages";
import { PosInt } from "@beep/repo-cli-kit/schema/PosInt";
import * as A from "effect/Array";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import { pipe } from "effect/Function";
import * as HashSet from "effect/HashSet";
import * as O from "effect/Option";
import * as Order from "effect/Order";
import * as Path from "effect/Path";
import * as R from "effect/Record";
import * as S from "effect/Schema";
import * as Str from "effect/String";
import { EXPLORATION_ATLAS_PATH } from "../Explore/Atlas.ts";
import { GoalStatus } from "../Goals/Goals.schemas.ts";
import { PORTFOLIO_INDEX_PATH } from "../Goals/PortfolioIndex.ts";
import { QualityTaskName } from "../Quality/Quality.schemas.ts";
import type * as Command from "effect/cli/Command";

const $I = $RepoCliId.create("commands/Docs/DocsLinks");

const LIVE_DOCUMENT =
  /^(?:AGENTS\.md|(?:docs|\.patterns|\.claude\/skills)\/.+\.md|goals\/(?:[^/]+\/)?(?:SPEC|PLAN|README)\.md)$/;
const DATED_RECORD = /^docs\/reports\/|\/(?:decisions|history|research)\//;
const GOAL_FOLDER = /^goals\/([^/]+)\//;
const SKILL_FOLDER = /^\.claude\/skills\/([^/]+)\//;
const FENCED_BLOCK = /^[ \t>]*(`{3,}|~{3,})[^\n]*\n[\s\S]*?(?:^[ \t>]*\1[`~]*[ \t]*$|(?![\s\S]))/gm;
const INLINE_CODE = /(?<!`)(`+)(?!`)(?:(?!\n[ \t>]*\n)[\s\S])+?(?<!`)\1(?!`)/g;
const LINK_TARGET = /(?:\]\(\s*|^ {0,3}\[[^\]^][^\]]*\]:\s*)<?((?:[^\s<>()]|\([^\s<>()]*\))+)/gm;
const NOT_RELATIVE = /^(?:[a-z][a-z0-9+.-]*:|[/#])/i;
const BEEP_COMMAND = /\bbun run beep((?:[ \t]+[a-z][a-z0-9-]*(?![^\s,;:.)'"`]))+)/g;
const GENERATED_DOCUMENTS = [PORTFOLIO_INDEX_PATH, EXPLORATION_ATLAS_PATH];

/**
 * One reference in a live document that leads nowhere.
 *
 * **Example** (Name a dead link)
 *
 * ```ts import.meta.vitest name="Name a dead link"
 * import { DeadDocReference } from "@beep/repo-cli/commands/Docs"
 *
 * DeadDocReference.make({ file: "AGENTS.md", line: 3, message: "dead link: gone.md" }).line // => 3
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class DeadDocReference extends S.Opaque<DeadDocReference, { readonly brand: unique symbol }>()(
  S.Struct({ file: S.String, line: PosInt, message: S.String }).pipe(
    $I.annoteSchema("DeadDocReference", {
      description: "A dead relative link or an unknown `beep` command, with the place that names it.",
    })
  )
) {}

const decodeSkillsLock = S.decodeUnknownEffect(
  S.fromJsonString(S.Struct({ skills: S.Record(S.String, S.Struct({ _tag: S.String })) }))
);
const decodeGoalStatus = S.decodeUnknownEffect(
  S.fromJsonString(S.Struct({ initiative: S.Struct({ status: GoalStatus }) }))
);
const isClosedStatus = S.is(GoalStatus.omit(["active", "paused"]));

const firstGroup = (text: string, pattern: RegExp): O.Option<string> =>
  O.flatMap(Str.match(pattern)(text), (match) => A.get(match, 1));

const matchesOf = (text: string, pattern: RegExp) =>
  A.map(A.fromIterable(Str.matchAll(pattern)(text)), (match) => ({
    span: match[0],
    group: `${match[1]}`,
    start: Number(match.index),
  }));

const blankOut = (text: string, pattern: RegExp): string =>
  A.reduce(
    matchesOf(text, pattern),
    text,
    (rest, { span, start }) =>
      Str.slice(0, start)(rest) + Str.replace(/[^\n]/g, " ")(span) + Str.slice(start + Str.length(span))(rest)
  );

const linkedPath = (target: string): string => {
  const relative = A.headNonEmpty(Str.split(/[?#]/)(target));
  return O.getOrElse(O.liftThrowable(decodeURI)(relative), () => relative);
};

const unknownWord = (command: Command.Command.Any, words: ReadonlyArray<string>): boolean => {
  const children = A.flatMap(command.subcommands, ({ commands }) => commands);
  return A.match(words, {
    onEmpty: () => false,
    onNonEmpty: ([word, ...rest]) =>
      A.isReadonlyArrayNonEmpty(children) &&
      O.match(
        A.findFirst(children, (child) => child.name === word || child.alias === word),
        { onNone: () => true, onSome: (child) => unknownWord(child, rest) }
      ),
  });
};

const isTaskOnlyName = S.is(QualityTaskName.omit(["lint"]));

const namesNoCommand = (root: Command.Command.Any, words: A.NonEmptyReadonlyArray<string>): boolean =>
  !isTaskOnlyName(A.headNonEmpty(words)) && unknownWord(root, words);

/**
 * Lists the dead links and unknown commands of one document.
 *
 * **Details**
 *
 * Links are read outside code, commands only inside it. A command is checked up to its first flag,
 * placeholder or argument.
 *
 * **Example** (Refuse a link to a file that is gone)
 *
 * ```ts import.meta.vitest name="Refuse a link to a file that is gone"
 * import { findDeadDocReferences } from "@beep/repo-cli/commands/Docs"
 * import * as Command from "effect/cli/Command"
 * import * as HashSet from "effect/HashSet"
 *
 * const dead = findDeadDocReferences(
 *   { file: "docs/a.md", text: "[b](b.md) [c](c.md)", readsCommands: true },
 *   { paths: HashSet.make("docs/b.md"), resolve: (_file, target) => `docs/${target}`, root: Command.make("beep") }
 * )
 *
 * dead.length // => 1
 * dead[0]?.message // => "dead link: c.md"
 * ```
 *
 * @param document - Repository path, text, and whether its commands are ours.
 * @param checkout - Files and folders of the checkout, the link resolver, and the root command.
 * @returns The dead references in line order.
 * @category utilities
 * @since 0.0.0
 */
export const findDeadDocReferences = (
  document: { readonly file: string; readonly text: string; readonly readsCommands: boolean },
  checkout: {
    readonly paths: HashSet.HashSet<string>;
    readonly resolve: (file: string, target: string) => string;
    readonly root: Command.Command.Any;
  }
): ReadonlyArray<DeadDocReference> => {
  const { file, text } = document;
  const found = (start: number, message: string) =>
    DeadDocReference.make({ file, line: A.length(Str.split("\n")(Str.slice(0, start)(text))), message });
  const prose = blankOut(text, FENCED_BLOCK);
  const deadLinks = pipe(
    matchesOf(blankOut(prose, INLINE_CODE), LINK_TARGET),
    A.filter(
      ({ group }) =>
        !NOT_RELATIVE.test(group) && !HashSet.has(checkout.paths, checkout.resolve(file, linkedPath(group)))
    ),
    A.map(({ group, start }) => found(start, `dead link: ${group}`))
  );
  const code = A.appendAll(
    matchesOf(text, FENCED_BLOCK),
    A.map(matchesOf(prose, INLINE_CODE), ({ span, start }) => ({ span: Str.replace(/\n[ \t>]*/g, " ")(span), start }))
  );
  const unknownCommands = A.flatMap(document.readsCommands ? code : [], (block) =>
    pipe(
      matchesOf(block.span, BEEP_COMMAND),
      A.filter(({ group }) => namesNoCommand(checkout.root, Str.split(/[ \t]+/)(Str.trim(group)))),
      A.map(({ span, start }) => found(block.start + start, `unknown command: ${span}`))
    )
  );
  return A.sortWith(A.appendAll(deadLinks, unknownCommands), (reference) => reference.line, Order.Number);
};

const withFolders = (files: ReadonlyArray<string>): HashSet.HashSet<string> =>
  HashSet.fromIterable(
    A.flatMap(files, (file) =>
      A.scan(Str.split("/")(file), "", (folder, name) => (Str.isEmpty(folder) ? name : `${folder}/${name}`))
    )
  );

/**
 * Reads every live document of a checkout and lists its dead references.
 *
 * **Details**
 *
 * A link target counts as present when Git tracks it or would add it, so a sparse checkout gives the
 * same answer as a full one. The two generated indexes that Git ignores count as present too, and so does the
 * `decisions/` folder of a goal: the generated block links it before the first decision exists.
 *
 * **Example** (Build the check for a checkout)
 *
 * ```ts import.meta.vitest name="Build the check for a checkout"
 * import { readDeadDocReferences } from "@beep/repo-cli/commands/Docs"
 * import * as Command from "effect/cli/Command"
 * import * as Effect from "effect/Effect"
 *
 * Effect.isEffect(readDeadDocReferences("/repo", Command.make("beep"))) // => true
 * ```
 *
 * @param repoRoot - Repository root directory.
 * @param root - The root command whose tree names every known command.
 * @returns The number of documents read and their dead references.
 * @category utilities
 * @since 0.0.0
 */
export const readDeadDocReferences = Effect.fn("Docs.readDeadDocReferences")(function* (
  repoRoot: string,
  root: Command.Command.Any
) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const git = yield* Git;
  const readText = Effect.fnUntraced(function* (file: string) {
    const absolute = path.join(repoRoot, file);
    return (yield* fs.exists(absolute)) ? O.some(yield* fs.readFileString(absolute)) : O.none<string>();
  });
  const isOpenGoal = Effect.fnUntraced(function* (slug: string) {
    const manifest = yield* Effect.transposeOption(
      O.map(yield* readText(`goals/${slug}/ops/manifest.json`), decodeGoalStatus)
    );
    return !O.exists(manifest, ({ initiative }) => isClosedStatus(initiative.status));
  });
  const tracked = A.map(yield* git.lsFiles(repoRoot), (entry) => entry.path);
  const files = A.appendAll(tracked, yield* git.untrackedFiles(repoRoot));
  const decisionFolders = A.map(files, Str.replace(/^(goals\/[^/]+)\/.*$/, "$1/decisions"));
  const paths = withFolders(A.flatten([files, GENERATED_DOCUMENTS, decisionFolders]));
  const lock = yield* Effect.transposeOption(O.map(yield* readText("skills-lock.json"), decodeSkillsLock));
  const skills = O.match(lock, { onNone: R.empty<string, { readonly _tag: string }>, onSome: (value) => value.skills });
  const isVendored = (file: string): boolean =>
    pipe(
      firstGroup(file, SKILL_FOLDER),
      O.flatMap((name) => R.get(skills, name)),
      O.exists(({ _tag }) => _tag === "vendored")
    );
  const live = yield* pipe(
    A.dedupe(files),
    A.filter((file) => LIVE_DOCUMENT.test(file) && !DATED_RECORD.test(file)),
    Effect.filter((file) =>
      O.match(firstGroup(file, GOAL_FOLDER), { onNone: () => Effect.succeed(true), onSome: isOpenGoal })
    )
  );
  const resolve = (file: string, target: string): string =>
    path.relative(repoRoot, path.resolve(repoRoot, path.dirname(file), target));
  const findings = yield* Effect.forEach(live, (file) =>
    Effect.map(
      readText(file),
      O.match({
        onNone: A.empty<DeadDocReference>,
        onSome: (text) =>
          findDeadDocReferences({ file, text, readsCommands: !isVendored(file) }, { paths, resolve, root }),
      })
    )
  );
  return { documents: A.length(live), findings: A.flatten(findings) };
});
