/**
 * The changed-file record GitHub's diff entries project to.
 *
 * **Details**
 *
 * `PullRequest.listFiles` reads the files endpoint of a pull request and
 * projects each entry with {@link fileOf}.
 *
 * @packageDocumentation
 * @since 0.0.0
 */
import { $GithubId } from "@beep/identity/packages";
import { LiteralKit } from "@beep/schema/LiteralKit";
import * as O from "@beep/utils/Option";
import * as Effect from "effect/Effect";
import { dual } from "effect/Function";
import * as S from "effect/Schema";
import { GitHubError } from "./GitHubError.ts";

const $I = $GithubId.create("GitHubCommit");

/**
 * **Example** (Validate a renamed file status)
 *
 * ```ts
 * import { FileStatus } from "@beep/github/GitHubCommit";
 * import * as S from "effect/Schema";
 *
 * console.log(S.is(FileStatus)("renamed")); // true
 * ```
 *
 * @public
 * @category schemas
 * @since 0.0.0
 */
export const FileStatus = LiteralKit([
  "added",
  "removed",
  "modified",
  "renamed",
  "copied",
  "changed",
  "unchanged",
]).pipe($I.annoteSchema("FileStatus", { description: "How a file changed in a commit or a comparison." }));

/**
 * @public
 * @category type-level
 * @since 0.0.0
 */
export type FileStatus = typeof FileStatus.Type;

/**
 * **Example** (Inspect the path before a rename)
 *
 * ```ts
 * import { CommitFile } from "@beep/github/GitHubCommit";
 *
 * const file = CommitFile.make({
 *   path: "src/new.ts",
 *   status: "renamed",
 *   additions: 2,
 *   deletions: 1,
 *   previousPath: "src/old.ts",
 * });
 * console.log(file.previousPath); // src/old.ts
 * ```
 *
 * @public
 * @category models
 * @since 0.0.0
 */
export class CommitFile extends S.Opaque<CommitFile, { readonly brand: unique symbol }>()(
  S.Struct({
    /** Repository-relative path, after any rename. */
    path: S.String.pipe(
      $I.annoteKey("CommitFile.path", { description: "Repository-relative path, after any rename." })
    ),
    /** What happened to it. */
    status: FileStatus.pipe($I.annoteKey("CommitFile.status", { description: "What happened to it." })),
    /** Lines added. */
    additions: S.Int.pipe($I.annoteKey("CommitFile.additions", { description: "Lines added." })),
    /** Lines removed. */
    deletions: S.Int.pipe($I.annoteKey("CommitFile.deletions", { description: "Lines removed." })),
    /** The path before a rename or copy. */
    previousPath: S.optionalKey(S.String).pipe(
      $I.annoteKey("CommitFile.previousPath", { description: "The path before a rename or copy." })
    ),
  }).pipe($I.annoteSchema("CommitFile", { description: "One changed file." }))
) {}

/**
 * The minimum of GitHub's `diff-entry` payload the {@link CommitFile}
 * projection reads.
 *
 * **Details**
 *
 * Exported for `PullRequest.listFiles`, whose files endpoint answers with the
 * same wire shape; not re-exported from the package entrypoint.
 *
 * **Example** (Validate a diff entry)
 *
 * ```ts
 * import { RawFile } from "@beep/github/GitHubCommit";
 * import * as S from "effect/Schema";
 *
 * const entry = { filename: "src/parser.ts", status: "modified", additions: 3, deletions: 1 };
 * console.log(S.is(RawFile)(entry)); // true
 * ```
 *
 * @category schemas
 * @since 0.0.0
 */
export class RawFile extends S.Opaque<RawFile, { readonly brand: unique symbol }>()(
  S.Struct({
    /** Lines added. */
    additions: S.Finite.pipe($I.annoteKey("RawFile.additions", { description: "Lines added." })),
    /** Lines removed. */
    deletions: S.Finite.pipe($I.annoteKey("RawFile.deletions", { description: "Lines removed." })),
    /** Repository-relative path, after any rename. */
    filename: S.String.pipe(
      $I.annoteKey("RawFile.filename", { description: "Repository-relative path, after any rename." })
    ),
    /** The path before a rename or copy. */
    previous_filename: S.optionalKey(S.String).pipe(
      $I.annoteKey("RawFile.previous_filename", { description: "The path before a rename or copy." })
    ),
    /** GitHub's change status, validated against {@link FileStatus} by the projection. */
    status: S.String.pipe(
      $I.annoteKey("RawFile.status", { description: "GitHub's change status, validated by the projection." })
    ),
  }).pipe($I.annoteSchema("RawFile", { description: "The diff-entry fields the CommitFile projection reads." }))
) {}

/**
 * @category type-level
 * @since 0.0.0
 */
export declare namespace RawFile {
  /**
   * The plain diff-entry shape accepted by {@link fileOf}, so a caller can pass a REST payload.
   *
   * @category type-level
   * @since 0.0.0
   */
  export type Encoded = typeof RawFile.Encoded;
}

/**
 * Project a `diff-entry` to a {@link CommitFile}. Shared with
 * `PullRequest.listFiles`; not re-exported from the package entrypoint.
 *
 * **Example** (Project a GitHub diff entry)
 *
 * ```ts
 * import { fileOf } from "@beep/github/GitHubCommit";
 * import * as Effect from "effect/Effect";
 *
 * const file = Effect.runSync(fileOf({
 *   filename: "src/parser.ts",
 *   status: "modified",
 *   additions: 3,
 *   deletions: 1,
 * }, "example"));
 * console.log(file.path); // src/parser.ts
 * ```
 *
 * @category mapping
 * @since 0.0.0
 */
export const fileOf: {
  (raw: RawFile.Encoded, operation: string): Effect.Effect<CommitFile, GitHubError>;
  (operation: string): (raw: RawFile.Encoded) => Effect.Effect<CommitFile, GitHubError>;
} = dual(
  2,
  Effect.fn("GitHubCommit.fileOf")(function* (raw: RawFile.Encoded, operation: string) {
    return yield* S.decodeUnknownEffect(CommitFile)({
      path: raw.filename,
      status: raw.status,
      additions: raw.additions,
      deletions: raw.deletions,
      ...O.getSomesStruct({ previousPath: O.fromUndefinedOr(raw.previous_filename) }),
    }).pipe(
      Effect.mapError((error) => GitHubError.decode(operation, "GitHub returned an unexpected commit file", error))
    );
  })
);
