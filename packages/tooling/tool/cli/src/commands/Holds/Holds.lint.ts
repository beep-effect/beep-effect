/**
 * Every version the root configuration holds back or forces has a decision file that says why.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { DomainError, findRepoRoot } from "@beep/repo-utils";
import * as A from "effect/Array";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as HashSet from "effect/HashSet";
import * as Path from "effect/Path";
import { decisionsFor, governableNames } from "../Decisions/index.ts";

const HOLD_FILES = [
  { file: "syncpack.config.ts", held: /^heldDependencies\./u },
  { file: "package.json", held: /^(?:overrides|patchedDependencies)\./u },
  { file: "osv-scanner.toml", held: /^/u },
] as const;

/**
 * List the holds and the ones without a decision file under the root `decisions/` directory.
 *
 * **Details**
 *
 * A hold is a name in `heldDependencies` of `syncpack.config.ts`, a root override, a patched dependency, or a package
 * or advisory that `osv-scanner.toml` accepts. `beep decisions check` refuses the other direction: a decision file
 * whose hold is gone.
 *
 * **Example** (Check the repository)
 *
 * ```ts import.meta.vitest name="Check the repository's holds"
 * import * as Effect from "effect/Effect"
 * import { checkHolds } from "@beep/repo-cli/commands/Holds"
 *
 * Effect.isEffect(checkHolds(".")) // => true
 * ```
 *
 * @param cwd - Any directory inside the repository.
 * @returns Every hold as `<file>#<name>`, and those no decision governs.
 * @category use-cases
 * @since 0.0.0
 */
export const checkHolds = Effect.fn("Holds.checkHolds")(function* (cwd: string) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const root = yield* findRepoRoot(cwd);
  const holds = yield* Effect.forEach(
    HOLD_FILES,
    Effect.fnUntraced(function* ({ file, held }) {
      const text = yield* fs
        .readFileString(path.join(root, file))
        .pipe(Effect.mapError(DomainError.newCause(`Failed to read ${file}`)));
      const names = yield* Effect.fromOption(governableNames({ file, text }), () =>
        DomainError.newMessage(`Failed to parse ${file}`)
      );
      return A.map(
        A.filter(names, (name) => held.test(name)),
        (name) => `${file}#${name}`
      );
    }),
    { concurrency: 1 }
  );
  const decisions = yield* decisionsFor(
    root,
    A.map(HOLD_FILES, ({ file }) => file)
  );
  const governed = HashSet.fromIterable(A.flatMap(decisions, ({ governs }) => governs));
  const all = A.flatten(holds);
  return { holds: all, undecided: A.filter(all, (hold) => !HashSet.has(governed, hold)) };
});
