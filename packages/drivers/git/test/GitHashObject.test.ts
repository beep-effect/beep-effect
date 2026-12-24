import { Git, GitCommandError } from "@beep/git/Git";
import { GitCommand } from "@beep/git/GitCommand";
import { parseObjectId } from "@beep/git/internal/parsers";
import { assert, describe, it } from "@effect/vitest";
import { assertFailure, assertSuccess } from "@effect/vitest/utils";
import * as A from "effect/Array";
import * as Cause from "effect/Cause";
import * as ConfigProvider from "effect/ConfigProvider";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as O from "effect/Option";
import * as Result from "effect/Result";
import * as Stream from "effect/Stream";
import * as Str from "effect/String";
import { scripted } from "./fixtures.ts";
import type { GitInvocation } from "@beep/git/GitCommand";
import type { ScriptResult } from "./fixtures.ts";

const cwd = "/repo";
const blobId = Str.repeat(40)("b");

const isSshProbe = (args: ReadonlyArray<string>): boolean =>
  args[0] === "config" && args[1] === "--get" && (args[2] === "core.sshCommand" || args[2] === "ssh.variant");

const run = <A, E>(
  program: Effect.Effect<A, E, Git>,
  byArgs: (args: ReadonlyArray<string>) => ScriptResult,
  seen: Array<ReadonlyArray<string>> = []
) =>
  Effect.scopedWith((scope) =>
    Effect.flatMap(
      Layer.buildWithScope(
        Git.layer.pipe(
          Layer.provide(
            Layer.mergeAll(
              scripted((args) => {
                if (isSshProbe(args)) return { exit: 1 };
                seen.push(args);
                return byArgs(args);
              }),
              ConfigProvider.layer(ConfigProvider.fromEnvRecord({}))
            )
          )
        ),
        scope
      ),
      (context) => Effect.provideContext(program, context)
    )
  );

const decodeStdin = Effect.fnUntraced(function* (invocation: GitInvocation) {
  const stdin = invocation.command.options.stdin;
  if (stdin === undefined || typeof stdin === "string" || typeof stdin === "number" || "stream" in stdin)
    return O.none<string>();
  const chunks = yield* Stream.runCollect(stdin);
  return O.some(
    A.join(
      A.map(chunks, (chunk) => new TextDecoder().decode(chunk)),
      ""
    )
  );
});

describe("GitCommand.hashObject", () => {
  it.effect("hashObject feeds the content on stdin and never writes the object", () =>
    Effect.gen(function* () {
      const invocation = GitCommand.hashObject("feat: subject\n");
      assert.deepStrictEqual(invocation.redactedArgs, ["hash-object", "--no-filters", "--stdin"]);
      assert.isFalse(A.contains(invocation.redactedArgs, "-w"));
      const stdin = yield* decodeStdin(invocation);
      assert.deepStrictEqual(stdin, O.some("feat: subject\n"));
    })
  );
});

describe("parseObjectId", () => {
  it("parseObjectId trims one id and rejects anything else", () => {
    assertSuccess(parseObjectId(`${blobId}\n`), blobId);
    assertSuccess(parseObjectId(`${Str.repeat(64)("d")}\n`), Str.repeat(64)("d"));
    assertFailure(parseObjectId("ABC\n"), 'expected one object id, received "ABC\\n"');
  });
});

describe("Git.hashObject", () => {
  it.effect("answers the trimmed blob id", () =>
    Effect.gen(function* () {
      const seen: Array<ReadonlyArray<string>> = [];
      const id = yield* run(
        Effect.flatMap(Git, (git) => git.hashObject(cwd, "body\n")),
        () => ({ stdout: `${blobId}\n` }),
        seen
      );
      assert.strictEqual(id, blobId);
      assert.deepStrictEqual(seen, [["hash-object", "--no-filters", "--stdin"]]);
    })
  );

  it.effect("output that is not one object id fails closed", () =>
    Effect.gen(function* () {
      const failure = yield* Effect.flip(
        run(
          Effect.flatMap(Git, (git) => git.hashObject(cwd, "body\n")),
          () => ({ stdout: "garbage\n" })
        )
      );
      assert.instanceOf(failure, GitCommandError);
      assert.strictEqual(failure.kind, "failed");
    })
  );

  it.effect("an unknown-ref classification is a named defect, never a typed error", () =>
    Effect.gen(function* () {
      const cause = yield* run(
        Effect.flatMap(Git, (git) => git.hashObject(cwd, "body\n")),
        () => ({ stderr: "fatal: unknown revision", exit: 128 })
      ).pipe(Effect.sandbox, Effect.flip);
      assertSuccess(
        Cause.findDie(cause).pipe(Result.map((reason) => reason.defect)),
        'Git.hashObject: unexpected classification "unknownRef"'
      );
    })
  );
});
