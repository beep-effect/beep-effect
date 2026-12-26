/**
 * Finds dead relative links and unknown `bun run beep` commands in live documents.
 *
 * **Details**
 *
 * Live documents are `AGENTS.md`, `docs/`, `.patterns/`, `.claude/skills/` and the `README.md`,
 * `SPEC.md` and `PLAN.md` of every open goal. Dated records are history and stay unread. A vendored
 * skill is read for links only: its commands belong to its publisher. A document that the Markdown
 * parser cannot read is a finding of its own.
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
import * as Match from "effect/Match";
import * as O from "effect/Option";
import * as Path from "effect/Path";
import * as R from "effect/Record";
import * as Result from "effect/Result";
import * as S from "effect/Schema";
import * as Str from "effect/String";
import { fromMarkdown } from "mdast-util-from-markdown";
import { gfmFromMarkdown } from "mdast-util-gfm";
import { gfm } from "micromark-extension-gfm";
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
const NOT_RELATIVE = /^(?:[a-z][a-z0-9+.-]*:|[/#]|$)/i;
const FENCE = /^[`~]/;
const WORD_GAP = /(?:[ \t]|\\\n)+/g;
const BEEP_COMMAND =
  /\bbun(?:[ \t]|\\\n)+run(?:[ \t]|\\\n)+beep((?:(?:[ \t]|\\\n)+[a-z][a-z0-9-]*(?![^\s\\,;:.)'"`]))+)/gi;
const GENERATED_DOCUMENTS = [PORTFOLIO_INDEX_PATH, EXPLORATION_ATLAS_PATH];

/**
 * One reference in a live document that leads nowhere, or a document that cannot be read.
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
      description: "A dead relative link, an unknown `beep` command or unreadable Markdown, with its place.",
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

type DocumentNode = ReturnType<typeof fromMarkdown>["children"][number];

const nodesOf = (nodes: ReadonlyArray<DocumentNode>): ReadonlyArray<DocumentNode> =>
  A.flatMap(nodes, (node) => ("children" in node ? A.prepend(nodesOf(node.children), node) : [node]));

const readNodes = (text: string): Result.Result<ReadonlyArray<DocumentNode>, string> =>
  Result.try({
    try: () => nodesOf(fromMarkdown(text, { extensions: [gfm()], mdastExtensions: [gfmFromMarkdown()] }).children),
    catch: () => "unreadable Markdown: the parser failed on this document",
  });

const decodeLinkPath = S.decodeResult(S.StringFromUriComponent);

const linkProblem = (target: string, isPresent: (path: string) => boolean): O.Option<string> =>
  NOT_RELATIVE.test(target)
    ? O.none()
    : Result.match(decodeLinkPath(A.headNonEmpty(Str.split(/[?#]/)(target))), {
        onFailure: () => O.some(`malformed escape in link: ${target}`),
        onSuccess: (path) => (isPresent(path) ? O.none() : O.some(`dead link: ${target}`)),
      });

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

const unknownCommands = (
  root: Command.Command.Any,
  code: string
): ReadonlyArray<{ readonly line: number; readonly message: string }> =>
  pipe(
    A.fromIterable(Str.matchAll(BEEP_COMMAND)(code)),
    A.map((match) => ({
      line: A.length(Str.split("\n")(Str.slice(0, match.index)(code))) - 1,
      words: Str.split(" ")(Str.trim(Str.replace(WORD_GAP, " ")(`${match[1]}`))),
    })),
    A.filter(({ words }) => namesNoCommand(root, words)),
    A.map(({ line, words }) => ({ line, message: `unknown command: bun run beep ${A.join(words, " ")}` }))
  );

/**
 * Lists the dead links and unknown commands of one document.
 *
 * **Details**
 *
 * Links are read outside code, commands only inside it. A command is checked up to its first flag,
 * placeholder or argument. Markdown that the parser cannot read gives one finding on line 1.
 *
 * **Example** (Refuse a link to a file that is gone)
 *
 * ```ts import.meta.vitest name="Refuse a link to a file that is gone"
 * import { findDeadDocReferences } from "@beep/repo-cli/commands/Docs"
 * import * as Command from "effect/cli/Command"
 * import * as HashSet from "effect/HashSet"
 *
 * const dead = findDeadDocReferences({
 *   file: "docs/a.md",
 *   text: "[b](b.md) [c](c.md)",
 *   readsCommands: true,
 *   paths: HashSet.make("docs/b.md"),
 *   resolve: (_file, target) => `docs/${target}`,
 *   root: Command.make("beep")
 * })
 *
 * dead.length // => 1
 * dead[0]?.message // => "dead link: c.md"
 * ```
 *
 * @param input - The document with its path and text, whether its commands are ours, the files and
 * folders of the checkout, the link resolver, and the root command.
 * @returns The dead references in line order.
 * @category utilities
 * @since 0.0.0
 */
export const findDeadDocReferences = (input: {
  readonly file: string;
  readonly text: string;
  readonly readsCommands: boolean;
  readonly paths: HashSet.HashSet<string>;
  readonly resolve: (file: string, target: string) => string;
  readonly root: Command.Command.Any;
}): ReadonlyArray<DeadDocReference> => {
  const { file, paths, readsCommands, resolve, root, text } = input;
  const found = (line: number, message: string) => DeadDocReference.make({ file, line: PosInt.make(line), message });
  const lineOf = (node: DocumentNode): number => Number(node.position?.start.line);
  const isPresent = (target: string): boolean => HashSet.has(paths, resolve(file, target));
  const commandsIn = (code: string, firstLine: number): ReadonlyArray<DeadDocReference> =>
    readsCommands ? A.map(unknownCommands(root, code), ({ line, message }) => found(firstLine + line, message)) : [];
  const problemsOf = (node: DocumentNode): ReadonlyArray<DeadDocReference> =>
    Match.value(node).pipe(
      Match.discriminator("type")("link", "image", "definition", ({ url }) =>
        A.map(O.toArray(linkProblem(url, isPresent)), (message) => found(lineOf(node), message))
      ),
      Match.discriminator("type")("inlineCode", ({ value }) =>
        commandsIn(Str.replace(/\n/g, " ")(value), lineOf(node))
      ),
      Match.discriminator("type")("code", ({ position, value }) =>
        commandsIn(value, lineOf(node) + Number(FENCE.test(Str.slice(position?.start.offset)(text))))
      ),
      Match.orElse(() => A.empty<DeadDocReference>())
    );
  return Result.match(readNodes(text), {
    onFailure: (message) => [found(1, message)],
    onSuccess: (nodes) => A.flatMap(nodes, problemsOf),
  });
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
    const isPresent = yield* fs.exists(absolute);
    return yield* isPresent ? Effect.asSome(fs.readFileString(absolute)) : Effect.succeedNone;
  });
  const isOpenGoal = Effect.fnUntraced(function* (slug: string) {
    const text = yield* readText(`goals/${slug}/ops/manifest.json`);
    const manifest = yield* Effect.transposeOption(O.map(text, decodeGoalStatus));
    return !O.exists(manifest, ({ initiative }) => isClosedStatus(initiative.status));
  });
  const tracked = yield* git.lsFiles(repoRoot);
  const untracked = yield* git.untrackedFiles(repoRoot);
  const files = A.appendAll(
    A.map(tracked, (entry) => entry.path),
    untracked
  );
  const decisionFolders = A.map(files, Str.replace(/^(goals\/[^/]+)\/.*$/, "$1/decisions"));
  const paths = withFolders(A.flatten([files, GENERATED_DOCUMENTS, decisionFolders]));
  const lockText = yield* readText("skills-lock.json");
  const lock = yield* Effect.transposeOption(O.map(lockText, decodeSkillsLock));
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
    Effect.filter(
      (file) => O.match(firstGroup(file, GOAL_FOLDER), { onNone: () => Effect.succeed(true), onSome: isOpenGoal }),
      { concurrency: 8 }
    )
  );
  const resolve = (file: string, target: string): string =>
    path.relative(repoRoot, path.resolve(repoRoot, path.dirname(file), target));
  const texts = yield* Effect.forEach(
    live,
    (file) =>
      Effect.map(
        readText(file),
        O.map((text) => findDeadDocReferences({ file, text, readsCommands: !isVendored(file), paths, resolve, root }))
      ),
    { concurrency: 8 }
  );
  const findings = A.getSomes(texts);
  return { documents: A.length(findings), findings: A.flatten(findings) };
});
