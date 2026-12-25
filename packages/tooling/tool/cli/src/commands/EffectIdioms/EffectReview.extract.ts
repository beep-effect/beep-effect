/**
 * Read the change a second look covers from git: which TypeScript files it
 * touches, their patches, and the lines of code it adds.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { Git } from "@beep/git/Git";
import { $RepoCliId } from "@beep/identity/packages";
import * as A from "effect/Array";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import { pipe } from "effect/Function";
import * as MutableHashSet from "effect/MutableHashSet";
import * as O from "effect/Option";
import * as Order from "effect/Order";
import * as Path from "effect/Path";
import * as S from "effect/Schema";
import * as Str from "effect/String";
import { ts } from "ts-morph";
import { isIdiomHintPath } from "../IdiomHook/IdiomSource.ts";
import { EffectIdiomsError } from "./EffectIdioms.errors.ts";
import { EffectChangeSource } from "./EffectReview.model.ts";

const $I = $RepoCliId.create("commands/EffectIdioms/EffectReview.extract");

const EffectChangedFile = S.Struct({
  file: S.NonEmptyString,
  patch: S.String,
  text: S.String,
  addedCode: S.Array(S.String),
}).pipe(
  $I.annoteSchema("EffectChangedFile", {
    description: "One changed file: its path in the repository, its patch, its new text and the lines of code it adds.",
  })
);

type EffectChangedFile = typeof EffectChangedFile.Type;

/**
 * **Example** (Hold an empty change)
 *
 * ```ts import.meta.vitest name="Hold an empty change"
 * import { EffectChange } from "@beep/repo-cli/commands/EffectIdioms"
 *
 * EffectChange.make({ source: "staged", files: [] }).files.length // => 0
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class EffectChange extends S.Opaque<EffectChange, { readonly brand: unique symbol }>()(
  S.Struct({ source: EffectChangeSource, files: S.Array(EffectChangedFile) }).pipe(
    $I.annoteSchema("EffectChange", {
      description: "The change a second look reads, with its files from the largest patch to the smallest.",
    })
  )
) {}

const TYPESCRIPT = { findRenames: 50, pathspec: ["*.ts", "*.tsx"] };

const FILE_PATCH = /^(?=diff --git )/m;

const NEW_PATH = /^\+\+\+ ("?)b\/(.+?)\1\t?$/m;

const QUOTED_PIECE = /\\([0-7]{3})|\\(.)|[^\\]+/g;

const ESCAPED_CHARACTERS: Readonly<Record<string, string>> = {
  a: "\u0007",
  b: "\b",
  t: "\t",
  n: "\n",
  v: "\v",
  f: "\f",
  r: "\r",
};

const HUNK = /^@@ -\S+ \+(\d+)/;

const LONE_BRACKETS = /^[[\](){}<>;,]*$/;

const largestFirst: Order.Order<EffectChangedFile> = Order.mapInput(
  Order.flip(Order.Number),
  (changed: EffectChangedFile) => Str.length(changed.patch)
);

const unquoteGitPath = (quoted: string): string => {
  const encoder = new TextEncoder();
  const bytes = A.flatMap(A.fromIterable(Str.matchAll(QUOTED_PIECE)(quoted)), ([piece, octal, escaped]) =>
    octal === undefined
      ? A.fromIterable(encoder.encode(escaped === undefined ? piece : (ESCAPED_CHARACTERS[escaped] ?? escaped)))
      : [Number.parseInt(octal, 8)]
  );
  return new TextDecoder().decode(Uint8Array.from(bytes));
};

const newPathOf = (patch: string): O.Option<string> =>
  O.map(Str.match(NEW_PATH)(patch), ([, quote, file = ""]) => (quote === "" ? file : unquoteGitPath(file)));

const addedLineNumbers = (patch: string): ReadonlyArray<number> => {
  const [, numbers] = A.mapAccum(Str.split(patch, "\n"), 0, (next, line): readonly [number, O.Option<number>] => {
    const hunk = O.flatMap(Str.match(HUNK)(line), A.get(1));
    if (O.isSome(hunk)) {
      return [Number(hunk.value), O.none()];
    }
    if (next > 0 && Str.startsWith("+")(line)) {
      return [next + 1, O.some(next)];
    }
    return [next > 0 && Str.startsWith(" ")(line) ? next + 1 : next, O.none()];
  });
  return A.getSomes(numbers);
};

const codeLineNumbers = (file: string, text: string): MutableHashSet.MutableHashSet<number> => {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
  const lineOf = (position: number): number => source.getLineAndCharacterOfPosition(position).line + 1;
  const lines = MutableHashSet.empty<number>();
  const visit = (node: ts.Node): void => {
    if (ts.isImportDeclaration(node) || ts.isJSDoc(node)) {
      return;
    }
    const children = node.getChildren(source);
    if (A.isReadonlyArrayNonEmpty(children)) {
      A.forEach(children, visit);
    } else if (!LONE_BRACKETS.test(node.getText(source))) {
      A.forEach(A.range(lineOf(node.getStart(source)), lineOf(node.getEnd())), (line) =>
        MutableHashSet.add(lines, line)
      );
    }
  };
  visit(source);
  return lines;
};

const addedCodeOf = (file: string, text: string, patch: string): ReadonlyArray<string> => {
  const code = codeLineNumbers(file, text);
  const lines = Str.split(text, "\n");
  const added = A.filter(addedLineNumbers(patch), (line) => MutableHashSet.has(code, line));
  return A.filter(A.getSomes(A.map(added, (line) => A.get(lines, line - 1))), Str.hasNonWhitespace);
};

/**
 * Read the change under review.
 *
 * **Details**
 *
 * Without `since` the change is what is staged; when nothing is staged it is
 * what differs from the last commit, new files that git does not track yet
 * included. With `since` it is what was committed after that commit. Tests,
 * generated files and declaration files are left out. Added code lines leave
 * out blank lines, imports, comments and lone brackets.
 *
 * **Example** (Build the program that reads the change)
 *
 * ```ts import.meta.vitest name="Build the program that reads the change"
 * import { readEffectChange } from "@beep/repo-cli/commands/EffectIdioms"
 * import * as Effect from "effect/Effect"
 * import * as O from "effect/Option"
 *
 * Effect.isEffect(readEffectChange(process.cwd(), O.none())) // => true
 * ```
 *
 * @param repoRoot - Absolute repository root.
 * @param since - The commit whose later commits are the change.
 * @returns The change, largest patch first.
 * @category use-cases
 * @since 0.0.0
 */
export const readEffectChange = Effect.fn("EffectReview.readChange")(function* (
  repoRoot: string,
  since: O.Option<string>
) {
  const git = yield* Git;
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const textAt = (ref: string) => (file: string) =>
    git
      .show(repoRoot, ref, file)
      .pipe(Effect.flatMap(Effect.fromOption), EffectIdiomsError.mapError(`could not read ${file}`));
  const sourceAndPatches = Effect.gen(function* () {
    if (O.isSome(since)) {
      const base = yield* git.mergeBase(repoRoot, since.value, "HEAD");
      const patch = yield* git.diffPatch(repoRoot, { ...TYPESCRIPT, base, head: "HEAD" });
      return { source: EffectChangeSource.Enum.since, patches: [patch], textOf: textAt("HEAD") };
    }
    const staged = yield* git.stagedChanges(repoRoot);
    if (A.isReadonlyArrayNonEmpty(staged)) {
      const patch = yield* git.diffPatch(repoRoot, { ...TYPESCRIPT, cached: true });
      return { source: EffectChangeSource.Enum.staged, patches: [patch], textOf: textAt(":0") };
    }
    const patch = yield* git.diffPatch(repoRoot, { ...TYPESCRIPT, base: "HEAD" });
    const untracked = yield* git.untrackedFiles(repoRoot, { pathspec: TYPESCRIPT.pathspec });
    const created = yield* Effect.forEach(
      A.filter(untracked, isIdiomHintPath),
      (file) => git.diffPatch(repoRoot, { noIndex: ["/dev/null", file] }),
      { concurrency: 4 }
    );
    return {
      source: EffectChangeSource.Enum["last-commit"],
      patches: [patch, ...created],
      textOf: (file: string) =>
        fs.readFileString(path.join(repoRoot, file)).pipe(EffectIdiomsError.mapError(`could not read ${file}`)),
    };
  });
  const { source, patches, textOf } = yield* sourceAndPatches.pipe(
    EffectIdiomsError.mapError("could not read the change from git")
  );
  const changed = A.getSomes(
    A.map(A.flatMap(patches, Str.split(FILE_PATCH)), (patch) =>
      pipe(
        newPathOf(patch),
        O.filter(isIdiomHintPath),
        O.map((file) => ({ file, patch }))
      )
    )
  );
  const files = yield* Effect.forEach(
    changed,
    ({ file, patch }) =>
      Effect.map(textOf(file), (text) => ({ file, patch, text, addedCode: addedCodeOf(file, text, patch) })),
    { concurrency: 4 }
  );
  return EffectChange.make({ source, files: A.sort(files, largestFirst) });
});
