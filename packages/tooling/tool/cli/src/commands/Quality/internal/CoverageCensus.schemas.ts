/**
 * Wire contract between the coverage comparator and its warm census processes.
 *
 * @internal
 * @packageDocumentation
 * @since 0.0.0
 */
import { $RepoCliId } from "@beep/identity/packages";
import * as S from "effect/Schema";

const $I = $RepoCliId.create("commands/Quality/internal/CoverageCensus.schemas");

/**
 * **Example** (Ask for a package's tests and V8 sources)
 *
 * ```ts import.meta.vitest name="Ask for a package's tests and V8 sources"
 * import { CoverageCensusRequest } from "@beep/repo-cli/test/Quality"
 *
 * const request = CoverageCensusRequest.make({
 *   cwd: "/repo/packages/example",
 *   argv: ["vitest", "run", "--coverage"],
 *   provider: "v8"
 * })
 * request.provider // => "v8"
 * ```
 *
 * @internal
 * @category models
 * @since 0.0.0
 */
export class CoverageCensusRequest extends S.Opaque<CoverageCensusRequest, { readonly brand: unique symbol }>()(
  S.Struct({
    cwd: S.NonEmptyString,
    argv: S.Array(S.String),
    provider: S.optionalKey(S.Literals(["istanbul", "v8"])),
  }).pipe(
    $I.annoteSchema("CoverageCensusRequest", {
      description:
        "One canonical Vitest command to resolve in its package directory; a provider also asks for its coverage sources.",
    })
  )
) {}

/**
 * **Example** (Report a command whose configuration did not load)
 *
 * ```ts import.meta.vitest name="Report a command whose configuration did not load"
 * import { CoverageCensusEntry } from "@beep/repo-cli/test/Quality"
 *
 * const entry = CoverageCensusEntry.cases.refused.make({ message: "Cannot resolve the configuration" })
 * entry._tag // => "refused"
 * ```
 *
 * @internal
 * @category schemas
 * @since 0.0.0
 */
export const CoverageCensusEntry = S.TaggedUnion({
  listed: { testFiles: S.Array(S.String), sources: S.Array(S.String) },
  refused: { message: S.String },
}).pipe(
  $I.annoteSchema("CoverageCensusEntry", {
    description: "The configured test files and sources of one requested command, or the reason it could not be read.",
  })
);

/** @internal @category type-level @since 0.0.0 */
export type CoverageCensusEntry = typeof CoverageCensusEntry.Type;

/**
 * **Example** (Read the runtime that answered)
 *
 * ```ts import.meta.vitest name="Read the runtime that answered"
 * import { CoverageCensusReceipt } from "@beep/repo-cli/test/Quality"
 *
 * const receipt = CoverageCensusReceipt.make({ testRuntime: "node", runtimeVersion: "22.23.4", entries: [] })
 * receipt.runtimeVersion // => "22.23.4"
 * ```
 *
 * @internal
 * @category models
 * @since 0.0.0
 */
export class CoverageCensusReceipt extends S.Opaque<CoverageCensusReceipt, { readonly brand: unique symbol }>()(
  S.Struct({
    testRuntime: S.Literals(["bun", "node"]),
    runtimeVersion: S.NonEmptyString,
    entries: S.Array(CoverageCensusEntry),
  }).pipe(
    $I.annoteSchema("CoverageCensusReceipt", {
      description: "The runtime a census process really ran under and one entry per request, in request order.",
    })
  )
) {}

/**
 * **Example** (Name a unit command that runs under Bun)
 *
 * ```ts import.meta.vitest name="Name a unit command that runs under Bun"
 * import { CoverageCensusInvocation, CoverageCensusRequest } from "@beep/repo-cli/test/Quality"
 *
 * const invocation = CoverageCensusInvocation.make({
 *   packageName: "@beep/example",
 *   testRuntime: "bun",
 *   testEnvironment: {},
 *   request: CoverageCensusRequest.make({ cwd: "/repo/packages/example", argv: ["vitest", "run"] })
 * })
 * invocation.testRuntime // => "bun"
 * ```
 *
 * @internal
 * @category models
 * @since 0.0.0
 */
export class CoverageCensusInvocation extends S.Opaque<CoverageCensusInvocation, { readonly brand: unique symbol }>()(
  S.Struct({
    packageName: S.NonEmptyString,
    testRuntime: S.Literals(["bun", "node"]),
    testEnvironment: S.Record(S.String, S.String),
    request: CoverageCensusRequest,
  }).pipe(
    $I.annoteSchema("CoverageCensusInvocation", {
      description: "A census request with the package, runtime and environment its canonical command runs under.",
    })
  )
) {}

/**
 * **Example** (Read the sources of an answered command)
 *
 * ```ts import.meta.vitest name="Read the sources of an answered command"
 * import {
 *   CoverageCensusAnswer,
 *   CoverageCensusInvocation,
 *   CoverageCensusRequest
 * } from "@beep/repo-cli/test/Quality"
 *
 * const answer = CoverageCensusAnswer.make({
 *   invocation: CoverageCensusInvocation.make({
 *     packageName: "@beep/example",
 *     testRuntime: "node",
 *     testEnvironment: {},
 *     request: CoverageCensusRequest.make({ cwd: "/repo/packages/example", argv: ["vitest", "run"] })
 *   }),
 *   runtimeVersion: "22.23.4",
 *   testFiles: ["/repo/packages/example/test/index.test.ts"],
 *   sources: ["/repo/packages/example/src/index.ts"]
 * })
 * answer.sources.length // => 1
 * ```
 *
 * @internal
 * @category models
 * @since 0.0.0
 */
export class CoverageCensusAnswer extends S.Opaque<CoverageCensusAnswer, { readonly brand: unique symbol }>()(
  S.Struct({
    invocation: CoverageCensusInvocation,
    runtimeVersion: S.NonEmptyString,
    testFiles: S.Array(S.String),
    sources: S.Array(S.String),
  }).pipe(
    $I.annoteSchema("CoverageCensusAnswer", {
      description: "The absolute test files and sources a warm process resolved for one census invocation.",
    })
  )
) {}
