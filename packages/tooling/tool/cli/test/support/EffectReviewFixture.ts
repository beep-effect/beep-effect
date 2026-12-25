import { EffectSuggestion } from "@beep/repo-cli/commands/EffectIdioms";
import { findRepoRoot } from "@beep/repo-utils";
import * as A from "effect/Array";
import * as ConfigProvider from "effect/ConfigProvider";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import * as ChildProcess from "effect/process/ChildProcess";
import * as S from "effect/Schema";
import { FIXTURE_GIT_ENV, gitFixture } from "./CommandTest.ts";

export const DEMO_FILE = "packages/demo/src/Demo.ts";

export const DEMO_TEXT = `import * as A from "effect/Array";

export const evens = (xs: ReadonlyArray<number>): ReadonlyArray<number> => A.filter(xs, (n) => n % 2 === 0);

export const size = (xs: ReadonlyArray<number>): number => xs.length;

export const first = (xs: ReadonlyArray<number>): number | undefined => xs[0];

export const seen = new Map<string, number>();

export const wrong: string = 1;
`;

export const ADVICE_FILE = "github.com__example__demo.jsonl";

const LINKED_PACKAGES = ["effect", "tsrs", ".bin/tsrs"];

const REFERENCES = ".claude/skills/effect-first-development/references";

const fixtureTsconfig = S.encodeEffect(S.fromJsonString(S.Unknown))({
  compilerOptions: {
    target: "ES2022",
    module: "ESNext",
    moduleResolution: "bundler",
    strict: true,
    noUncheckedIndexedAccess: true,
    skipLibCheck: true,
    types: [],
  },
});

export const runFixtureGit = Effect.fn("EffectReviewFixture.git")(function* (
  root: string,
  args: ReadonlyArray<string>
) {
  const child = yield* ChildProcess.make("git", args, {
    cwd: root,
    stdin: "ignore",
    stdout: "ignore",
    stderr: "ignore",
    extendEnv: true,
    env: FIXTURE_GIT_ENV,
  });
  const exitCode = yield* child.exitCode;
  return yield* exitCode === 0 ? Effect.void : Effect.die(`git ${A.join(args, " ")} exited ${exitCode}`);
}, Effect.scoped);

export const commitFixture = Effect.fn("EffectReviewFixture.commit")(function* (root: string) {
  yield* runFixtureGit(root, ["-c", "commit.gpgsign=false", "commit", "-q", "--no-verify", "-m", "fixture"]);
});

export const writeFixtureFile = Effect.fn("EffectReviewFixture.write")(function* (
  root: string,
  file: string,
  text: string
) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  yield* fs.makeDirectory(path.dirname(path.join(root, file)), { recursive: true });
  yield* fs.writeFileString(path.join(root, file), text);
});

/**
 * Turns a directory into a committed repository that `effect-idioms review` and `try` can work on: one
 * package file with two old problems, a tsconfig, and the real `effect`, `tsrs`, page and list by link.
 *
 * **Example** (Prepare a fixture)
 * ```ts
 * import { effectReviewRepository } from "./EffectReviewFixture.ts";
 * import * as Effect from "effect/Effect";
 *
 * console.log(Effect.isEffect(effectReviewRepository("/tmp/fixture"))) // true
 * ```
 *
 * @category testing
 * @since 0.0.0
 */
export const effectReviewRepository = Effect.fn("EffectReviewFixture.repository")(function* (root: string) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const repoRoot = yield* findRepoRoot(import.meta.dirname);
  const tsconfig = yield* fixtureTsconfig;
  yield* writeFixtureFile(root, "bun.lock", "{}\n");
  yield* writeFixtureFile(root, ".gitignore", "node_modules\n.beep\n");
  yield* writeFixtureFile(root, "tsconfig.json", tsconfig);
  yield* writeFixtureFile(root, DEMO_FILE, DEMO_TEXT);
  yield* fs.makeDirectory(path.join(root, "node_modules", ".bin"), { recursive: true });
  yield* Effect.forEach(
    LINKED_PACKAGES,
    (name) => fs.symlink(path.join(repoRoot, "node_modules", name), path.join(root, "node_modules", name)),
    { concurrency: 1, discard: true }
  );
  yield* fs.makeDirectory(path.join(root, path.dirname(REFERENCES)), { recursive: true });
  yield* fs.symlink(path.join(repoRoot, REFERENCES), path.join(root, REFERENCES));
  yield* gitFixture(root);
  yield* runFixtureGit(root, ["remote", "add", "origin", "https://github.com/example/demo.git"]);
  yield* commitFixture(root);
});

export const withAdviceRecord =
  ({ advice, home = "/nowhere" }: { readonly advice: string; readonly home?: string }) =>
  <Value, Failure, Services>(effect: Effect.Effect<Value, Failure, Services>) =>
    Effect.provideService(
      effect,
      ConfigProvider.ConfigProvider,
      ConfigProvider.fromEnv({
        env: { BEEP_EFFECT_ADVICE_STATE_ROOT: advice, HOME: home, CLAUDE_CODE_SESSION_ID: "session-one" },
      })
    );

type FixtureEdit = readonly [oldText: string, newText: string];

export const suggest = ({
  edits,
  file = DEMO_FILE,
  reason = "One export does it.",
}: {
  readonly edits: readonly [FixtureEdit, ...ReadonlyArray<FixtureEdit>];
  readonly file?: string;
  readonly reason?: string;
}): EffectSuggestion =>
  EffectSuggestion.make({
    file,
    edits: A.map(edits, ([oldText, newText]) => ({ oldText, newText })),
    export: "effect/Array.length",
    basis: "knowledge",
    reason,
  });

export const demoLines = (count: number): string =>
  A.join(
    A.makeBy(count, (index) => `export const added${index} = Effect.succeed(${index});\n`),
    ""
  );
