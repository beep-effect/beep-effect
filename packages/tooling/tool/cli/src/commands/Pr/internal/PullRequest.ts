/**
 * What the pull request commands read about one pull request before they change it.
 *
 * @internal
 * @packageDocumentation
 * @since 0.0.0
 */

import { $RepoCliId } from "@beep/identity/packages";
import * as Argument from "effect/cli/Argument";
import * as Effect from "effect/Effect";
import * as S from "effect/Schema";
import { gh } from "../Gh.ts";

const $I = $RepoCliId.create("commands/Pr/internal/PullRequest");

/**
 * @internal
 * @category models
 * @since 0.0.0
 */
export class PullRequest extends S.Opaque<PullRequest, { readonly brand: unique symbol }>()(
  S.Struct({
    body: S.String,
    headRefOid: S.String,
    isDraft: S.Boolean,
    labels: S.Array(S.Struct({ name: S.String })),
    state: S.Literals(["OPEN", "CLOSED", "MERGED"]),
  }).pipe(
    $I.annoteSchema("PullRequest", { description: "The state, head commit, labels and body of one pull request." })
  )
) {}

const decodePullRequest = S.decodeEffect(S.fromJsonString(PullRequest));

/**
 * The number that names a pull request on the command line.
 *
 * @internal
 * @category cli-commands
 * @since 0.0.0
 */
export const numberArgument = Argument.Int("number").pipe(Argument.withDescription("The pull request's number"));

/**
 * Reads a pull request of the checkout's repository.
 *
 * @internal
 * @category queries
 * @since 0.0.0
 */
export const readPullRequest = Effect.fn("Pr.readPullRequest")(function* (cwd: string, number: number) {
  const answer = yield* gh(cwd, ["pr", "view", `${number}`, "--json", "body,headRefOid,isDraft,labels,state"], "");
  return yield* decodePullRequest(answer);
});
