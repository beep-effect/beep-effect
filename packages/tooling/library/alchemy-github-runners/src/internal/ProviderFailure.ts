/**
 * Safe diagnostic fields for runner fleet operations.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import * as O from "effect/Option"

import type { AwsApiError, GitHubApiError } from "../RunnerFleet.errors.ts"

/**
 * Selects the provider operation and response metadata without copying error text.
 *
 * @category utilities
 */
export const providerFields = (error: AwsApiError | GitHubApiError) => ({
  operation: error.operation,
  code: O.getOrNull(error.code),
  status: O.getOrNull(error.status)
})

/**
 * Treats rate limits and failures without a definitive client status as transient.
 *
 * @category utilities
 */
export const retryableResponse = (error: AwsApiError | GitHubApiError) =>
  (error._tag === "GitHubApiError" && error.rateLimited) ||
  !O.exists(error.status, (status) => status >= 400 && status < 500 && status !== 429)
