import { resolveBeepCacheRoot } from "@beep/repo-cli/test/RepoRun";
import { assert, it } from "@effect/vitest";
import * as ConfigProvider from "effect/ConfigProvider";
import * as Effect from "effect/Effect";
import { pipe } from "effect/Function";
import * as O from "effect/Option";
import * as Path from "effect/Path";
import * as Str from "effect/String";

type Env = Readonly<Record<string, string>>;
type Row = readonly [name: string, env: Env, expected: string | null];
type DivergentRow = readonly [name: string, env: Env, before: string | null, after: string | null];
type Resolved = string | O.Option<string>;

const inEnv =
  (env: Env) =>
  <E>(self: Effect.Effect<Resolved, E, Path.Path>): Effect.Effect<string | null, never, Path.Path> =>
    self.pipe(
      Effect.map((value) => (O.isOption(value) ? O.getOrNull(value) : value)),
      Effect.orElseSucceed((): string | null => null),
      Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromUnknown(env))
    );

/** An expected value resolved against the working directory, as `path.resolve` does. */
const fromCwd = (relative: string) => `cwd:${relative}`;

const expectedIn = (expected: string | null) =>
  Effect.map(Path.Path, (path) =>
    pipe(
      O.fromNullishOr(expected),
      O.filter(Str.startsWith("cwd:")),
      O.match({ onNone: () => expected, onSome: (relative) => path.resolve(Str.slice(4)(relative)) })
    )
  );

const matrix = (
  title: string,
  resolve: (env: Env) => Effect.Effect<string | null, never, Path.Path>,
  rows: ReadonlyArray<Row>,
  divergent: ReadonlyArray<DivergentRow>
) =>
  it.layer(Path.layer, { timeout: "10 seconds" })(title, (it) => {
    for (const [name, env, expected] of rows) {
      it.effect(name, () =>
        Effect.gen(function* () {
          const resolved1 = yield* resolve(env);
          const expectedIn3 = yield* expectedIn(expected);
          assert.strictEqual(resolved1, expectedIn3);
        })
      );
    }
    for (const [name, env, , after] of divergent) {
      it.effect(`${name} (diverges on purpose: XDG absolute-only)`, () =>
        Effect.gen(function* () {
          const resolved2 = yield* resolve(env);
          const expectedIn4 = yield* expectedIn(after);
          assert.strictEqual(resolved2, expectedIn4);
        })
      );
    }
  });

matrix(
  "resolveBeepCacheRoot",
  (env) => resolveBeepCacheRoot().pipe(inEnv(env)),
  [
    ["XDG_CACHE_HOME", { XDG_CACHE_HOME: "/x", HOME: "/h" }, "/x"],
    ["a trailing slash on XDG_CACHE_HOME", { XDG_CACHE_HOME: "/x/" }, "/x"],
    ["the HOME default", { HOME: "/h" }, "/h/.cache"],
    ["an empty XDG_CACHE_HOME", { XDG_CACHE_HOME: "", HOME: "/h" }, "/h/.cache"],
    ["a trailing slash on HOME", { HOME: "/h/" }, "/h/.cache"],
    ["the TMPDIR rung", { TMPDIR: "/t" }, "/t"],
    ["the /tmp default", {}, "/tmp"],
    ["an empty HOME", { HOME: "", TMPDIR: "/t" }, "/t"],
  ],
  [
    ["a relative XDG_CACHE_HOME", { XDG_CACHE_HOME: "relative", HOME: "/h" }, fromCwd("relative"), "/h/.cache"],
    ["a padded XDG_CACHE_HOME", { XDG_CACHE_HOME: " /x", HOME: "/h" }, fromCwd(" /x"), "/h/.cache"],
    ["a relative HOME", { HOME: "relative", TMPDIR: "/t" }, fromCwd("relative/.cache"), "/t"],
  ]
);

// `XdgBase` is POSIX-only, so a drive or UNC root (`@beep/xdg/Absolute` `isAbsoluteWin32`) keeps
// its rung beside it instead of falling through to TMPDIR. Under the POSIX `Path` layer these rows
// pin the selected rung; on Windows the same values were what the hand-written resolver used.
matrix(
  "resolveBeepCacheRoot Windows roots",
  (env) => resolveBeepCacheRoot().pipe(inEnv(env)),
  [
    ["a Windows drive XDG_CACHE_HOME", { XDG_CACHE_HOME: "C:\\cache", HOME: "/h" }, "C:\\cache"],
    ["a UNC XDG_CACHE_HOME", { XDG_CACHE_HOME: "\\\\srv\\cache", HOME: "/h" }, "\\\\srv\\cache"],
    ["a Windows drive HOME", { HOME: "C:\\Users\\dev", TMPDIR: "/t" }, "C:\\Users\\dev/.cache"],
    ["a UNC HOME", { HOME: "\\\\srv\\home", TMPDIR: "/t" }, "\\\\srv\\home/.cache"],
    [
      "a relative XDG_CACHE_HOME beside a Windows drive HOME",
      { XDG_CACHE_HOME: "relative", HOME: "C:\\Users\\dev" },
      "C:\\Users\\dev/.cache",
    ],
    ["a POSIX XDG_CACHE_HOME beats a Windows drive HOME", { XDG_CACHE_HOME: "/x", HOME: "C:\\Users\\dev" }, "/x"],
    ["a drive-relative HOME is not a root", { HOME: "C:relative", TMPDIR: "/t" }, "/t"],
    ["a single-backslash XDG_CACHE_HOME is not a root", { XDG_CACHE_HOME: "\\single", HOME: "/h" }, "/h/.cache"],
  ],
  []
);
