import { corpusRestoreRunMainOptions } from "@beep/corpus-restore/CorpusRestore.main";
import {
  noteProcessStreamWriteFailure,
  ProcessStreamName,
  resetProcessStreamStateForTesting,
} from "@beep/repo-cli-kit/cli/Stdout";
import { expect, it } from "@effect/vitest";
import * as A from "effect/Array";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as P from "effect/Predicate";
import { vi } from "vitest";

const runtime = vi.hoisted(() => ({ runMain: vi.fn() }));
vi.mock("@effect/platform-bun/BunRuntime", () => ({ runMain: runtime.runMain }));

it.effect("hands the main effect and its run options to BunRuntime.runMain", () =>
  Effect.gen(function* () {
    yield* Effect.promise(() => import("@beep/corpus-restore/bin"));
    expect(runtime.runMain).toHaveBeenCalledOnce();
    const [main, options] = runtime.runMain.mock.calls[0] ?? [];
    expect(Effect.isEffect(main)).toBe(true);
    expect(options).toBe(corpusRestoreRunMainOptions);
    expect(options.disableErrorReporting).toBe(true);
  })
);

it.effect("drains the stream console, then reports and exits with the teardown's code", () =>
  Effect.gen(function* () {
    const exit = vi.spyOn(process, "exit").mockImplementation(() => undefined as never);
    const code = yield* Effect.callback<number>((resume) => {
      corpusRestoreRunMainOptions.teardown(Exit.fail("restore failed"), (reported) => resume(Effect.succeed(reported)));
    });
    expect(code).toBe(1);
    expect(exit).toHaveBeenCalledWith(1);
    exit.mockRestore();
  })
);

it.effect.each(ProcessStreamName.literals)("reports dropped %s lines on the other stream before it exits", (stream) =>
  Effect.gen(function* () {
    const lines = A.empty<string>();
    const other = ProcessStreamName.is.stdout(stream) ? process.stderr : process.stdout;
    const capture = (chunk: string | Uint8Array, onWritten?: () => void): boolean => {
      lines.push(P.isString(chunk) ? chunk : new TextDecoder().decode(chunk));
      onWritten?.();
      return true;
    };
    const exit = vi.spyOn(process, "exit").mockImplementation(() => undefined as never);
    const write = vi.spyOn(other, "write").mockImplementation(capture as typeof other.write);
    resetProcessStreamStateForTesting();
    noteProcessStreamWriteFailure(stream, "EPIPE");
    const code = yield* Effect.callback<number>((resume) => {
      corpusRestoreRunMainOptions.teardown(Exit.fail("restore failed"), (reported) => resume(Effect.succeed(reported)));
    });
    write.mockRestore();
    resetProcessStreamStateForTesting();
    expect(code).toBe(1);
    expect(lines).toStrictEqual([
      `[beep-cli] ${stream} write failed: EPIPE; later ${stream} lines are dropped\n`,
      `[corpus-restore] exiting with code 1; ${stream} write failed: EPIPE; 1 line(s) dropped\n`,
    ]);
    expect(exit).toHaveBeenCalledWith(1);
    exit.mockRestore();
  })
);
