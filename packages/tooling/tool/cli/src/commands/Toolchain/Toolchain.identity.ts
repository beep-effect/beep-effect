/**
 * The typecheck compiler's identity: the installed `tsrs` must be the Effect
 * build that the root catalog pins.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { $RepoCliId } from "@beep/identity/packages";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as O from "effect/Option";
import * as Path from "effect/Path";
import * as S from "effect/Schema";
import * as Str from "effect/String";
import { captureRun } from "../Gate/GateRuntime.ts";

const $I = $RepoCliId.create("commands/Toolchain/Toolchain.identity");

const CompilerPins = S.Struct({
  catalog: S.Struct({ "@effect/tsgo": S.String, tsrs: S.String }),
}).pipe(
  $I.annoteSchema("CompilerPins", {
    description: "The two root catalog pins that together name the patched typecheck compiler.",
  })
);
const decodeCompilerPins = S.decodeUnknownOption(S.fromJsonString(CompilerPins));

/**
 * **Example** (Explain an unpatched compiler)
 *
 * ```ts
 * import { CompilerIdentityMismatch } from "@beep/repo-cli/commands/Toolchain"
 *
 * const error = CompilerIdentityMismatch.make({
 *   expected: "+effect-tsgo.0.74.4 (tsrs 7.1.0-beta.tsrs8,",
 *   installed: "Version 7.1.0-beta (tsrs 7.1.0-beta.tsrs8)",
 *   message: "The typecheck compiler is unpatched."
 * })
 * console.log(error._tag) // "CompilerIdentityMismatch"
 * ```
 *
 * @category errors
 * @since 0.0.0
 */
export class CompilerIdentityMismatch extends S.TaggedError<
  CompilerIdentityMismatch,
  { readonly brand: unique symbol }
>($I`CompilerIdentityMismatch`)(
  "CompilerIdentityMismatch",
  { expected: S.String, installed: S.String, message: S.String },
  $I.annoteError<CompilerIdentityMismatch>("CompilerIdentityMismatch", {
    description: "The installed tsrs is not the Effect build the root catalog pins, so its type checks prove nothing.",
  })
) {}

/**
 * Refuse to type-check with a compiler other than the pinned Effect build.
 *
 * **Details**
 *
 * Runs `node_modules/.bin/tsrs --version` once and looks for both catalog pins
 * in it. The stock compiler reports no Effect diagnostics, so it passes code
 * that fails in CI.
 *
 * **Gotchas**
 *
 * A root manifest whose catalog does not pin both packages has no identity to
 * compare and passes.
 *
 * **Example** (Guard a checkout)
 *
 * ```ts
 * import { requirePinnedCompiler } from "@beep/repo-cli/commands/Toolchain"
 * import * as Effect from "effect/Effect"
 *
 * console.log(Effect.isEffect(requirePinnedCompiler("/checkout"))) // true
 * ```
 *
 * @param repoRoot - The absolute repository root.
 * @returns Succeeds when the installed compiler carries both pins.
 * @category use-cases
 * @since 0.0.0
 */
export const requirePinnedCompiler = Effect.fn("Toolchain.requirePinnedCompiler")(function* (
  repoRoot: string,
  nextCommand: O.Option<string> = O.none()
) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const manifest = yield* fs.readFileString(path.join(repoRoot, "package.json")).pipe(Effect.option);
  const pins = O.flatMap(manifest, decodeCompilerPins);
  if (O.isNone(pins)) return;
  const { catalog } = pins.value;
  const expected = `+effect-tsgo.${catalog["@effect/tsgo"]} (tsrs ${catalog.tsrs},`;
  const installed = yield* captureRun({
    command: path.join(repoRoot, "node_modules", ".bin", "tsrs"),
    args: ["--version"],
    cwd: repoRoot,
  }).pipe(
    Effect.map(({ output }) => Str.trim(new TextDecoder().decode(output))),
    Effect.orElseSucceed(() => "")
  );
  if (Str.includes(expected)(installed)) return;
  const thenNext = O.match(nextCommand, { onNone: () => "", onSome: (command) => `, then \`${command}\`` });
  return yield* CompilerIdentityMismatch.make({
    expected,
    installed,
    message: `Refusing to type-check: wrong compiler. On a trusted branch, run \`bun install --frozen-lockfile && bun run prepare\` at the repository root${thenNext}. tsrs --version is "${installed || "unavailable"}", but package.json pins "${expected}"; this compiler can pass code that fails in CI.`,
  });
});
