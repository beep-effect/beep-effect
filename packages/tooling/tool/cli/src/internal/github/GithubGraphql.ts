/**
 * Map GraphQL errors to the GitHub client error type.
 *
 * @internal
 * @packageDocumentation
 * @since 0.0.0
 */

import { GitHubError } from "@beep/github/GitHubError";
import * as OptionUtils from "@beep/utils/Option";
import * as O from "effect/Option";
import type { GitHubGraphQLError } from "@beep/github/GraphQL";

/**
 * Fold a GraphQL failure into the one `GitHubError` taxonomy (same `kind`
 * literals), so callers handle a single error type.
 *
 * **Example** (Fold a rate-limit failure)
 *
 * ```ts
 * import { graphqlErrorToGitHubError } from "@beep/repo-cli/test/SharedInternals"
 * import { GitHubGraphQLError } from "@beep/github/GraphQL"
 *
 * const error = graphqlErrorToGitHubError(GitHubGraphQLError.decode("q", "bad"))
 * console.log(error.kind) // "decode"
 * ```
 *
 * @param error - The GraphQL failure.
 * @returns The equivalent `GitHubError`.
 * @category errors
 * @since 0.0.0
 */
export const graphqlErrorToGitHubError = (error: GitHubGraphQLError): GitHubError =>
  GitHubError.make({
    kind: error.kind,
    operation: error.operation,
    reason: error.reason,
    ...OptionUtils.getSomesStruct({ retryAfterMillis: O.fromUndefinedOr(error.retryAfterMillis) }),
  });
