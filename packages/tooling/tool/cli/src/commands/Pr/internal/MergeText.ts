/**
 * The squash commit message a merge writes: the pull request's title and the co-authors of its commits.
 *
 * @internal
 * @packageDocumentation
 * @since 0.0.0
 */

import { GitHubClient } from "@beep/github/GitHubClient";
import { GitHubError } from "@beep/github/GitHubError";
import { Repo } from "@beep/github/Repo";
import { $RepoCliId } from "@beep/identity/packages";
import * as A from "effect/Array";
import * as Effect from "effect/Effect";
import * as O from "effect/Option";
import * as S from "effect/Schema";
import * as Str from "effect/String";
import { pinnedSquashCommitTitle, SquashCommitMessage } from "./SquashCommitlint.ts";
import type { GithubPullRequestRecord } from "../../../internal/github/GithubRest.ts";

const $I = $RepoCliId.create("commands/Pr/internal/MergeText");

const CO_AUTHOR = "co-authored-by:";

const CommitAddress = S.String.check(S.isPattern(/^[^<>\n]*$/u)).pipe(
  $I.annoteSchema("CommitAddress", {
    description: "The address in a commit, which git keeps free of angle brackets and line breaks.",
  })
);

class PullCommit extends S.Opaque<PullCommit, { readonly brand: unique symbol }>()(
  S.Struct({
    author: S.OptionFromNullOr(S.Struct({ login: S.optionalKey(S.String) })),
    commit: S.Struct({
      author: S.OptionFromNullOr(S.Struct({ name: S.String, email: CommitAddress })),
      message: S.String,
    }),
  }).pipe($I.annoteSchema("PullCommit", { description: "One commit of a pull request: who wrote it and its message." }))
) {}

const decodePullCommits = S.decodeUnknownEffect(S.Array(PullCommit));

const peopleOf = ({ commit }: PullCommit): ReadonlyArray<string> => [
  ...A.getSomes([O.map(commit.author, ({ email, name }) => `${name} <${email}>`)]),
  ...A.map(
    A.filter(Str.split(commit.message, "\n"), (line) => Str.startsWith(CO_AUTHOR)(Str.toLowerCase(line))),
    (line) => Str.trim(Str.slice(Str.length(CO_AUTHOR))(line))
  ),
];

/**
 * Reads the commits of a pull request and writes its squash commit message.
 *
 * **Details**
 *
 * The header is the title with the number. The body has one `Co-authored-by` line for
 * each other person who wrote a commit or is named in one, and nothing else. The
 * author of the pull request is left out, with every address used on their commits.
 *
 * **Example** (Reference the reader)
 *
 * ```ts import.meta.vitest name="Reference the reader"
 * import { readMergeText } from "@beep/repo-cli/commands/Pr/internal/MergeText"
 *
 * typeof readMergeText // => "function"
 * ```
 *
 * @param pull - The pull request to merge.
 * @returns The header and the body of the squash commit.
 * @category services
 * @since 0.0.0
 */
export const readMergeText = Effect.fn("Pr.readMergeText")(function* (pull: GithubPullRequestRecord) {
  const client = yield* GitHubClient;
  const { owner, repo } = yield* Repo;
  const commits = yield* client
    .paginate("GET /repos/{owner}/{repo}/pulls/{pull_number}/commits", { owner, repo, pull_number: pull.number })
    .pipe(
      Effect.flatMap(decodePullCommits),
      Effect.catchTag("SchemaError", (cause) =>
        Effect.fail(GitHubError.decode("Pr.readMergeText", "the commit list did not match its schema", cause))
      )
    );
  const own = A.filter(commits, ({ author }) => O.exists(author, ({ login }) => login === pull.author));
  const ownAddresses = A.map(A.getSomes(A.map(own, ({ commit }) => commit.author)), ({ email }) =>
    Str.toLowerCase(`<${email}>`)
  );
  const coAuthors = A.filter(
    A.dedupe(A.flatMap(commits, peopleOf)),
    (person) => !A.some(ownAddresses, (address) => Str.endsWith(address)(Str.toLowerCase(person)))
  );
  return SquashCommitMessage.make({
    header: pinnedSquashCommitTitle(pull.title, pull.number),
    body: A.join(
      A.map(coAuthors, (person) => `Co-authored-by: ${person}`),
      "\n"
    ),
  });
});
