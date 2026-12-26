/**
 * Predict GitHub's default squash message, then lint the explicit body-folded
 * message the merge gate sends.
 *
 * **Details**
 *
 * `main` is PR-only and every PR is squash-merged, so the commit that reaches
 * `main` is composed server-side from the pull request, not from any commit a
 * PR-head Commitlint run ever saw. The main lint range is previous-main..new-main,
 * so a squash message that fails `commitlint.config.ts` turns the required
 * Commitlint check red on `main` with nothing but the next merge to clear it
 * (episode ep47, 2026-10-19: a 102-character `* <subject>` bullet from a
 * round-2 commit). {@link predictSquashCommitMessage} is the pure model of
 * GitHub's composition under the repository's `squash_merge_commit_title` /
 * `squash_merge_commit_message` settings, recorded from merged squashes on
 * `main`; the reader folds its body with the existing word-boundary formatter,
 * then `lintSquashCommitMessage` runs the same `bunx commitlint` the CI
 * lane runs. The exact linted header/body is carried into the merge request.
 *
 * **Gotchas**
 *
 * The merge gate pins `commit_title` to `<PR title> (#n)` when it merges, so
 * the title the repository setting would compose is overridden there; the
 * reader passes that pinned title. Settings shape the default body; the gate
 * explicitly overrides it with the linted folded body. A stack merge sends that
 * message for its top layer only, so for a layer below it the reader lints
 * GitHub's own unpinned, unfolded default instead (`github-default`). GitHub
 * also appends normalized `Co-authored-by:` trailers after the `---------`
 * separator for some merges; they are shorter than any commitlint limit and
 * the prediction leaves them out.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { GitHubClient } from "@beep/github/GitHubClient";
import { GitHubRepository } from "@beep/github/GitHubRepository";
import { Repo } from "@beep/github/Repo";
import { $RepoCliId } from "@beep/identity/packages";
import { LiteralKit } from "@beep/schema";
import * as A from "effect/Array";
import * as Effect from "effect/Effect";
import { flow } from "effect/Function";
import * as O from "effect/Option";
import * as S from "effect/Schema";
import * as Str from "effect/String";
import { GithubRest } from "../../../internal/github/index.ts";
import {
  lintSquashCommitMessage,
  pinnedSquashCommitTitle,
  SquashCommitMessage,
} from "../../Pr/internal/SquashCommitlint.ts";
import { YeetCommandError } from "../Yeet.errors.ts";
import { foldCommitMessage, provideYeetGhLogin, yeetGithubFailure } from "./GhOps.ts";
import type * as SecureRandom from "effect/crypto/SecureRandom";
import type * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";
import type { RepoRunContext } from "../../../internal/repo-run/index.ts";
import type { SquashCommitlintReport } from "../../Pr/internal/SquashCommitlint.ts";

const $I = $RepoCliId.create("commands/Yeet/internal/SquashCommitlint");

/**
 * The repository's `squash_merge_commit_title` setting: where GitHub takes the
 * default squash title from when the merge does not pin one.
 *
 * **Example** (Narrow a title default)
 *
 * ```ts
 * import { GitHubSquashTitleDefault } from "@beep/repo-cli/test/Yeet"
 *
 * console.log(GitHubSquashTitleDefault.is.COMMIT_OR_PR_TITLE("COMMIT_OR_PR_TITLE")) // true
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export const GitHubSquashTitleDefault = LiteralKit(["PR_TITLE", "COMMIT_OR_PR_TITLE"]).pipe(
  $I.annoteSchema("GitHubSquashTitleDefault", {
    description: "GitHub's squash_merge_commit_title repository setting.",
  })
);

/**
 * @category models
 * @since 0.0.0
 */
export type GitHubSquashTitleDefault = typeof GitHubSquashTitleDefault.Type;

/**
 * The repository's `squash_merge_commit_message` setting: where GitHub takes
 * the default squash body from.
 *
 * **Example** (Narrow a message default)
 *
 * ```ts
 * import { GitHubSquashMessageDefault } from "@beep/repo-cli/test/Yeet"
 *
 * console.log(GitHubSquashMessageDefault.is.COMMIT_MESSAGES("COMMIT_MESSAGES")) // true
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export const GitHubSquashMessageDefault = LiteralKit(["PR_BODY", "COMMIT_MESSAGES", "BLANK"]).pipe(
  $I.annoteSchema("GitHubSquashMessageDefault", {
    description: "GitHub's squash_merge_commit_message repository setting.",
  })
);

/**
 * @category models
 * @since 0.0.0
 */
export type GitHubSquashMessageDefault = typeof GitHubSquashMessageDefault.Type;

/**
 * Both squash defaults of a repository, as `GET repos/{owner}/{repo}` reports them.
 *
 * **Example** (This repository's recorded settings)
 *
 * ```ts
 * import { GitHubSquashDefaults } from "@beep/repo-cli/test/Yeet"
 *
 * const defaults = GitHubSquashDefaults.make({ title: "COMMIT_OR_PR_TITLE", message: "COMMIT_MESSAGES" })
 * console.log(defaults.message) // "COMMIT_MESSAGES"
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class GitHubSquashDefaults extends S.Opaque<GitHubSquashDefaults, { readonly brand: unique symbol }>()(
  S.Struct({ title: GitHubSquashTitleDefault, message: GitHubSquashMessageDefault }).pipe(
    $I.annoteSchema("GitHubSquashDefaults", {
      description: "The repository's squash merge title and message defaults.",
    })
  )
) {}

/**
 * GitHub's own "Default message" squash setting, used when the repository
 * payload omits either field.
 *
 * **Example** (Read the fallback)
 *
 * ```ts
 * import { GITHUB_SQUASH_DEFAULTS_FALLBACK } from "@beep/repo-cli/test/Yeet"
 *
 * console.log(GITHUB_SQUASH_DEFAULTS_FALLBACK.title) // "COMMIT_OR_PR_TITLE"
 * ```
 *
 * @category constants
 * @since 0.0.0
 */
export const GITHUB_SQUASH_DEFAULTS_FALLBACK = GitHubSquashDefaults.make({
  title: "COMMIT_OR_PR_TITLE",
  message: "COMMIT_MESSAGES",
});

/**
 * Everything GitHub composes a squash message from, plus the title the merge
 * pins when it does.
 *
 * **Details**
 *
 * `commitMessages` are the full messages of the pull request's commits in
 * order (subject, blank line, body, trailers), as `pulls/{n}/commits` returns
 * them. `commitTitle` is the `commit_title` the merge request will send; the
 * merge gate always pins `<PR title> (#n)`, so it is `Some` there. With `None`
 * the title follows `defaults.title` the way GitHub's own button does.
 *
 * **Example** (Describe a two-commit pull request)
 *
 * ```ts
 * import { GitHubSquashDefaults, SquashMessageSource } from "@beep/repo-cli/test/Yeet"
 * import * as O from "effect/Option"
 *
 * const source = SquashMessageSource.make({
 *   prNumber: 1913,
 *   title: "docs(doctrine): admit Codex as step 2",
 *   body: "Summary",
 *   commitMessages: ["docs(doctrine): admit Codex as step 2\n\nWhy.", "chore(doctrine): re-request review"],
 *   defaults: GitHubSquashDefaults.make({ title: "COMMIT_OR_PR_TITLE", message: "COMMIT_MESSAGES" }),
 *   commitTitle: O.none(),
 * })
 * console.log(source.commitMessages.length) // 2
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class SquashMessageSource extends S.Opaque<SquashMessageSource, { readonly brand: unique symbol }>()(
  S.Struct({
    prNumber: S.Finite,
    title: S.String,
    body: S.String,
    commitMessages: S.Array(S.String),
    defaults: GitHubSquashDefaults,
    commitTitle: S.Option(S.String),
  }).pipe(
    $I.annoteSchema("SquashMessageSource", {
      description: "The pull request facts GitHub composes a squash commit message from.",
    })
  )
) {}

/**
 * The separator GitHub writes after the last commit bullet of a multi-commit squash body.
 *
 * **Example** (Read the separator)
 *
 * ```ts
 * import { GITHUB_SQUASH_BULLET_SEPARATOR } from "@beep/repo-cli/test/Yeet"
 *
 * console.log(GITHUB_SQUASH_BULLET_SEPARATOR) // "---------"
 * ```
 *
 * @category constants
 * @since 0.0.0
 */
export const GITHUB_SQUASH_BULLET_SEPARATOR = "---------";

const firstLine = (message: string): string => A.headNonEmpty(Str.split("\n")(message));

// The commit message below its subject line, trimmed the way GitHub writes it.
const commitBody = (message: string): string => Str.trim(A.join(A.drop(Str.split("\n")(Str.trim(message)), 1), "\n"));

// Recorded from squashes on main (d23e463b03, 4ff36bacc8, 7be3407ae1): one
// commit contributes its body alone; several contribute `* <full message>`
// bullets, blank-line separated, closed by the `---------` separator.
const commitMessagesBody = (messages: ReadonlyArray<string>): string =>
  A.match(messages, {
    onEmpty: () => Str.empty,
    onNonEmpty: (all) =>
      A.length(all) === 1
        ? commitBody(A.headNonEmpty(all))
        : A.join([...A.map(all, (message) => `* ${Str.trim(message)}`), GITHUB_SQUASH_BULLET_SEPARATOR], "\n\n"),
  });

const defaultTitle = (source: SquashMessageSource): string =>
  GitHubSquashTitleDefault.match(source.defaults.title, {
    PR_TITLE: () => source.title,
    COMMIT_OR_PR_TITLE: () =>
      A.length(source.commitMessages) === 1 ? firstLine(Str.trim(source.commitMessages[0] ?? "")) : source.title,
  });

/**
 * Compose the squash commit message GitHub writes for this source, pure.
 *
 * **Details**
 *
 * Header: the pinned `commitTitle` when there is one, else the repository's
 * title default (`PR_TITLE`, or the single commit's subject under
 * `COMMIT_OR_PR_TITLE`) followed by ` (#n)`. Body: under `COMMIT_MESSAGES`, a
 * single commit's body alone, or one `* <full message>` bullet per commit
 * closed by `---------`; under `PR_BODY` the pull request description; under
 * `BLANK` nothing. An empty header (a blank title and no commits) falls back to
 * `(#n)` so the message is never empty.
 *
 * **Example** (The ep47 shape: a long round-2 subject becomes a long bullet)
 *
 * ```ts
 * import { GitHubSquashDefaults, predictSquashCommitMessage, SquashMessageSource } from "@beep/repo-cli/test/Yeet"
 * import * as O from "effect/Option"
 *
 * const message = predictSquashCommitMessage(
 *   SquashMessageSource.make({
 *     prNumber: 1913,
 *     title: "docs(doctrine): admit Codex",
 *     body: "Summary",
 *     commitMessages: ["docs(doctrine): admit Codex\n\nWhy.", "chore(doctrine): re-request review"],
 *     defaults: GitHubSquashDefaults.make({ title: "COMMIT_OR_PR_TITLE", message: "COMMIT_MESSAGES" }),
 *     commitTitle: O.some("docs(doctrine): admit Codex (#1913)"),
 *   })
 * )
 * console.log(message.body.split("\n")[0]) // "* docs(doctrine): admit Codex"
 * ```
 *
 * @param source - The pull request facts and the pinned title.
 * @returns The predicted header and body.
 * @category workflows
 * @since 0.0.0
 */
export const predictSquashCommitMessage = (source: SquashMessageSource): SquashCommitMessage => {
  const title = O.getOrElse(source.commitTitle, () => Str.trim(`${defaultTitle(source)} (#${source.prNumber})`));
  const body = GitHubSquashMessageDefault.match(source.defaults.message, {
    PR_BODY: () => Str.trim(source.body),
    COMMIT_MESSAGES: () => commitMessagesBody(source.commitMessages),
    BLANK: () => Str.empty,
  });
  return SquashCommitMessage.make({ header: Str.isEmpty(title) ? `(#${source.prNumber})` : title, body });
};

const GhNullableText = S.String.pipe(S.NullOr, S.optionalKey);
const GhRepositorySquashSettings = S.Struct({
  squash_merge_commit_title: GhNullableText,
  squash_merge_commit_message: GhNullableText,
});
const GhPullCommits = S.Struct({ commit: S.Struct({ message: S.String }) }).pipe(S.Array);

const decodeSquashSettings = S.decodeUnknownEffect(GhRepositorySquashSettings);
const decodeCommits = S.decodeUnknownEffect(GhPullCommits);
const PULL_COMMITS_ROUTE = "GET /repos/{owner}/{repo}/pulls/{pull_number}/commits";

const decodeGithubAnswer = <A>(what: string, decode: (input: unknown) => Effect.Effect<A, S.SchemaError>) =>
  flow(decode, Effect.mapError(YeetCommandError.new(`Failed to decode ${what}.`)));

/**
 * Read the repository's squash defaults over REST; an omitted or unrecognised
 * field falls back to GitHub's own default for it.
 *
 * **Example** (Build the read effect)
 *
 * ```ts
 * import { readGitHubSquashDefaults } from "@beep/repo-cli/test/Yeet"
 *
 * console.log(typeof readGitHubSquashDefaults) // "function"
 * ```
 *
 * @category workflows
 * @since 0.0.0
 */
export const readGitHubSquashDefaults = Effect.fn("Yeet.readGitHubSquashDefaults")(function* (): Effect.fn.Return<
  GitHubSquashDefaults,
  YeetCommandError,
  GitHubRepository | Repo
> {
  const settings = yield* GitHubRepository.use((repository) => repository.settings).pipe(
    Effect.mapError(yeetGithubFailure("gh api repos")),
    Effect.flatMap(decodeGithubAnswer("the repository squash settings", decodeSquashSettings))
  );
  const title = O.fromNullishOr(settings.squash_merge_commit_title).pipe(
    O.filter(S.is(GitHubSquashTitleDefault)),
    O.getOrElse(() => GITHUB_SQUASH_DEFAULTS_FALLBACK.title)
  );
  const message = O.fromNullishOr(settings.squash_merge_commit_message).pipe(
    O.filter(S.is(GitHubSquashMessageDefault)),
    O.getOrElse(() => GITHUB_SQUASH_DEFAULTS_FALLBACK.message)
  );
  return GitHubSquashDefaults.make({ title, message });
});

/**
 * The pull request facts the squash reader needs: number, title and description.
 *
 * **Example** (Facts for a pull request without a description)
 *
 * ```ts
 * import { SquashPullRequestFacts } from "@beep/repo-cli/test/Yeet"
 * import * as O from "effect/Option"
 *
 * console.log(SquashPullRequestFacts.make({ number: 7, title: "fix(x): y", body: O.none() }).number) // 7
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class SquashPullRequestFacts extends S.Opaque<SquashPullRequestFacts, { readonly brand: unique symbol }>()(
  S.Struct({ number: S.Finite, title: S.String, body: S.Option(S.String) }).pipe(
    $I.annoteSchema("SquashPullRequestFacts", {
      description: "The pull request number, title and description the squash prediction reads.",
    })
  )
) {}

/**
 * **Details**
 *
 * - `merge-request`: the message the merge gate sends, the title pinned to
 *   `<PR title> (#n)` and the body folded under the line limit.
 * - `github-default`: the message GitHub writes when the merge request sends no
 *   title or message, unpinned and unfolded: the single commit's subject plus
 *   ` (#n)` over its body, or the PR title plus ` (#n)` over one bullet per
 *   commit. A stack merge sends its message for the top layer only, so every
 *   layer below the top lands with this one.
 *
 * **Example** (Narrow a target)
 *
 * ```ts
 * import { SquashCommitlintTarget } from "@beep/repo-cli/test/Yeet"
 *
 * console.log(SquashCommitlintTarget.is["github-default"]("github-default")) // true
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export const SquashCommitlintTarget = LiteralKit(["merge-request", "github-default"]).pipe(
  $I.annoteSchema("SquashCommitlintTarget", {
    description: "Which squash message is linted: the one the merge gate sends, or GitHub's own unpinned default.",
  })
);

/**
 * @category models
 * @since 0.0.0
 */
export type SquashCommitlintTarget = typeof SquashCommitlintTarget.Type;

/**
 * Predict the squash message the merge gate will produce for this pull request
 * and lint it: repository defaults and the PR commits over REST, the title
 * pinned to `<PR title> (#n)` and body folded before the exact message is sent.
 *
 * **Details**
 *
 * With `target` set to `github-default` it lints GitHub's own default instead:
 * no pinned title and no folding, exactly what lands for a stack layer below
 * the one the merge request names.
 *
 * **Example** (Build the read effect)
 *
 * ```ts
 * import { readSquashCommitlint } from "@beep/repo-cli/test/Yeet"
 *
 * console.log(typeof readSquashCommitlint) // "function"
 * ```
 *
 * @param context - Resolves the repository root the commitlint run executes in (and, for a number, the gh login).
 * @param facts - The pull request number, title and description the prediction is built from.
 * @param target - Which message to lint; the one the merge gate sends by default.
 * @returns The linted message and commitlint's verdict.
 * @category workflows
 * @since 0.0.0
 */
export const readSquashCommitlint = Effect.fn("Yeet.readSquashCommitlint")(function* (
  context: RepoRunContext,
  facts: SquashPullRequestFacts,
  target: SquashCommitlintTarget = "merge-request"
): Effect.fn.Return<
  SquashCommitlintReport,
  YeetCommandError,
  ChildProcessSpawner.ChildProcessSpawner | SecureRandom.SecureRandom | GitHubClient | GitHubRepository | Repo
> {
  const defaults = yield* readGitHubSquashDefaults();
  // The kit has no pull-request commit list, so every page is read through the client.
  const client = yield* GitHubClient;
  const { owner, repo } = yield* Repo;
  const commits = yield* client
    .paginate(PULL_COMMITS_ROUTE, { owner, repo, pull_number: facts.number })
    .pipe(
      Effect.mapError(yeetGithubFailure(`gh api pulls/${facts.number}/commits`)),
      Effect.flatMap(decodeGithubAnswer("the pull request commits", decodeCommits))
    );
  const sent = SquashCommitlintTarget.is["merge-request"](target);
  const predicted = predictSquashCommitMessage(
    SquashMessageSource.make({
      prNumber: facts.number,
      title: facts.title,
      body: O.getOrElse(facts.body, () => Str.empty),
      commitMessages: A.map(commits, (entry) => entry.commit.message),
      defaults,
      commitTitle: sent ? O.some(pinnedSquashCommitTitle(facts.title, facts.number)) : O.none(),
    })
  );
  // Prediction remains GitHub's unchanged default. The merge pins this explicit
  // body instead, so historical long subjects need no history rewrite or waiver;
  // GitHub's own default is linted exactly as GitHub writes it.
  const message = sent
    ? SquashCommitMessage.make({ header: predicted.header, body: foldCommitMessage(predicted.body) })
    : predicted;
  return yield* lintSquashCommitMessage(context, message);
});

/**
 * {@link readSquashCommitlint} for a pull request known only by number: reads
 * its title and description first.
 *
 * **Example** (Build the read effect)
 *
 * ```ts
 * import { readSquashCommitlintForPullRequest } from "@beep/repo-cli/test/Yeet"
 *
 * console.log(typeof readSquashCommitlintForPullRequest) // "function"
 * ```
 *
 * @param context - Resolves the repository root the commitlint run executes in (and, for a number, the gh login).
 * @param prNumber - Which pull request `pulls/{n}` reads before the commits and settings.
 * @returns The predicted message and commitlint's verdict.
 * @category workflows
 * @since 0.0.0
 */
export const readSquashCommitlintForPullRequest = Effect.fn("Yeet.readSquashCommitlintForPullRequest")(function* (
  context: RepoRunContext,
  prNumber: number
): Effect.fn.Return<
  SquashCommitlintReport,
  YeetCommandError,
  ChildProcessSpawner.ChildProcessSpawner | SecureRandom.SecureRandom
> {
  return yield* Effect.gen(function* () {
    const pull = yield* GithubRest.use((rest) => rest.pullRequest(prNumber)).pipe(
      Effect.mapError(yeetGithubFailure(`gh api pulls/${prNumber}`))
    );
    return yield* readSquashCommitlint(
      context,
      SquashPullRequestFacts.make({
        number: pull.number,
        title: pull.title,
        body: O.liftPredicate(pull.body, Str.isNonEmpty),
      })
    );
  }).pipe(provideYeetGhLogin(context.repoRoot));
});
