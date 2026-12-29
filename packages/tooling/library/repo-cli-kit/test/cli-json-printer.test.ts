import {
  CommandJsonOutput,
  DEFAULT_JSON_FORMATTING_OPTIONS,
  DEFAULT_JSON_PRETTY_MAX_LENGTH,
  printCommandJson,
  renderPrettyCommandJson,
} from "@beep/repo-cli-kit/cli/Json";
import { formatDurationSeconds, logTaggedSummary, makeTaggedLogger } from "@beep/repo-cli-kit/cli/Printer";
import {
  drainProcessStreams,
  resetProcessStreamStateForTesting,
  StreamWriteFailure,
} from "@beep/repo-cli-kit/cli/Stdout";
import { it } from "@beep/test-runner";
import { beforeEach, describe, expect, vi } from "@effect/vitest";
import { assertNone, assertSome } from "@effect/vitest/utils";
import * as A from "effect/Array";
import * as Console from "effect/Console";
import * as Effect from "effect/Effect";
import { identity } from "effect/Function";
import * as MutableRef from "effect/MutableRef";
import * as O from "effect/Option";
import * as Result from "effect/Result";
import * as S from "effect/Schema";
import * as Str from "effect/String";
import * as TestConsole from "effect/testing/TestConsole";

const UnknownJson = S.fromJsonString(S.Unknown);

describe("cli/Json renderPrettyCommandJson", () => {
  it("pretty-formats a compact JSON payload with a trailing newline", () => {
    const rendered = renderPrettyCommandJson(`{"ok":true}`);
    expect(rendered).toBe(`{\n  "ok": true\n}\n`);
  });

  it("preserves the digits of encoded integers beyond the safe range", () => {
    expect(renderPrettyCommandJson('{"id":9007199254740993}')).toBe('{\n  "id": 9007199254740993\n}\n');
  });

  it("uses the default two-space formatting options", () => {
    expect(DEFAULT_JSON_FORMATTING_OPTIONS.tabSize).toBe(2);
    expect(DEFAULT_JSON_FORMATTING_OPTIONS.insertSpaces).toBe(true);
    const rendered = renderPrettyCommandJson(`{"nested":{"a":1}}`);
    expect(rendered).toBe(`{\n  "nested": {\n    "a": 1\n  }\n}\n`);
  });

  it("skips reformatting and appends a newline when the payload exceeds maxLength", () => {
    const encoded = `{"ok":true}`;
    const capped = renderPrettyCommandJson(encoded, { maxLength: 1 });
    expect(capped).toBe(`${encoded}\n`);
  });

  it("formats normally when the payload is within maxLength", () => {
    const encoded = `{"ok":true}`;
    const rendered = renderPrettyCommandJson(encoded, { maxLength: DEFAULT_JSON_PRETTY_MAX_LENGTH });
    expect(rendered).toBe(`{\n  "ok": true\n}\n`);
  });

  it("treats the boundary length as within the cap (strictly-greater comparison)", () => {
    const encoded = `{"ok":true}`;
    const rendered = renderPrettyCommandJson(encoded, { maxLength: encoded.length });
    expect(rendered).toBe(`{\n  "ok": true\n}\n`);
  });

  it("exposes the shared 500k pretty-render cap constant", () => {
    expect(DEFAULT_JSON_PRETTY_MAX_LENGTH).toBe(500_000);
  });
});

describe("cli/Json printCommandJson", () => {
  beforeEach(resetProcessStreamStateForTesting);

  for (const mode of ["callback", "throw", "non-error-throw"] as const) {
    it.effect(
      `stops after the first chunk on a ${mode} error and reports it at drain`,
      Effect.fnUntraced(function* () {
        const attempts = MutableRef.make(0);
        const failure = MutableRef.make<O.Option<StreamWriteFailure>>(O.none());
        const markers = A.empty<string>();
        const originalOut = process.stdout.write;
        const originalErr = process.stderr.write;
        process.stdout.write = ((_chunk: Uint8Array, callback: (error?: Error | null) => void) => {
          MutableRef.incrementAndGet(attempts);
          if (mode === "callback") {
            callback(new Error("JSON EPIPE"));
            callback(new Error("duplicate"));
            return false;
          }
          if (mode === "non-error-throw") {
            throw "JSON EPIPE";
          }
          throw new Error("JSON EPIPE");
        }) as typeof process.stdout.write;
        process.stderr.write = ((chunk: Uint8Array, callback: () => void) => {
          markers.push(new TextDecoder().decode(chunk));
          callback();
          return true;
        }) as typeof process.stderr.write;
        try {
          yield* printCommandJson({ value: Str.repeat(20_000)("x") });
          drainProcessStreams((value) => MutableRef.set(failure, value));
          expect(MutableRef.get(attempts)).toBe(1);
          assertSome(
            MutableRef.get(failure),
            StreamWriteFailure.make({ stream: "stdout", message: "JSON EPIPE", droppedLines: 1 })
          );
          expect(markers).toEqual(["[beep-cli] stdout write failed: JSON EPIPE; later stdout lines are dropped\n"]);
        } finally {
          process.stdout.write = originalOut;
          process.stderr.write = originalErr;
        }
      })
    );
  }

  it.effect(
    "ignores duplicate chunk callbacks and completes once",
    Effect.fnUntraced(function* () {
      const originalOut = process.stdout.write;
      const callbacks = A.empty<() => void>();
      const lengths = A.empty<number>();
      const completions = MutableRef.make(0);
      process.stdout.write = ((chunk: Uint8Array, callback: () => void) => {
        lengths.push(chunk.byteLength);
        callbacks.push(callback);
        return true;
      }) as typeof process.stdout.write;
      try {
        const output = yield* CommandJsonOutput;
        yield* output(Str.repeat(20_000)("x")).pipe(
          Effect.tap(() =>
            Effect.sync(() => {
              MutableRef.incrementAndGet(completions);
            })
          ),
          Effect.forkChild
        );
        yield* Effect.yieldNow;
        for (const callback of callbacks) {
          callback();
          callback();
        }
        yield* Effect.yieldNow;
        expect(lengths).toEqual([8192, 8192, 3616]);
        expect(MutableRef.get(completions)).toBe(1);
        drainProcessStreams(assertNone);
      } finally {
        process.stdout.write = originalOut;
      }
    })
  );

  it.effect(
    "routes output through an injected writer",
    Effect.fnUntraced(function* () {
      const chunks: Array<string> = [];

      yield* printCommandJson({ ok: true }).pipe(
        Effect.provideService(CommandJsonOutput, (text) =>
          Effect.sync(() => {
            chunks.push(text);
          })
        )
      );

      expect(chunks).toEqual(['{"ok":true}\n']);
    })
  );

  it("emits payloads larger than 64 KiB intact in bounded stdout writes", () => {
    const payload = { value: Str.repeat(70_000)("x") };
    const moduleUrl = new URL("../src/cli/Json.ts", import.meta.url).href;
    const program = A.join(
      [
        `import { printCommandJson } from ${Result.getOrThrowWith(S.encodeUnknownResult(UnknownJson)(moduleUrl), identity)};`,
        'import * as Effect from "effect/Effect";',
        "const rawWrite = process.stdout.write.bind(process.stdout);",
        "process.stdout.write = (chunk, ...args) => {",
        '  const bytes = typeof chunk === "string" ? new TextEncoder().encode(chunk) : chunk;',
        '  if (bytes.byteLength > 8_192) throw new Error("oversized stdout write");',
        "  return rawWrite(bytes, ...args);",
        "};",
        'await Effect.runPromise(printCommandJson({ value: "x".repeat(70_000) }));',
      ],
      "\n"
    );
    const result = Bun.spawnSync(["bun", "--eval", program], {
      stderr: "pipe",
      stdout: "pipe",
    });
    const output = result.stdout.toString();

    expect(result.exitCode, `printCommandJson Bun child stderr: ${result.stderr.toString()}`).toBe(0);
    expect(result.stdout.byteLength).toBeGreaterThan(65_536);
    expect(output).toBe(`${Result.getOrThrowWith(S.encodeUnknownResult(UnknownJson)(payload), identity)}\n`);
  });

  it.effect(
    "writes the default output sink in bounded UTF-8 chunks",
    Effect.fnUntraced(function* () {
      const chunks: Array<Uint8Array> = [];
      const stdoutWrite = vi.spyOn(process.stdout, "write").mockImplementation(((
        chunk: Uint8Array,
        callback?: () => void
      ) => {
        chunks.push(chunk);
        callback?.();
        return true;
      }) as typeof process.stdout.write);

      try {
        const output = yield* CommandJsonOutput;
        yield* output("");
        yield* output(Str.repeat(20_000)("x"));

        expect(A.map(chunks, (chunk) => chunk.byteLength)).toEqual([8_192, 8_192, 3_616]);
        expect(Buffer.concat(chunks).toString()).toBe(Str.repeat(20_000)("x"));
      } finally {
        stdoutWrite.mockRestore();
      }
    })
  );
});

describe("cli/Printer formatDurationSeconds", () => {
  it("renders two-decimal seconds (data-first)", () => {
    expect(formatDurationSeconds(1234, 2)).toBe("1.23s");
  });

  it("renders one-decimal seconds (data-first)", () => {
    expect(formatDurationSeconds(1234, 1)).toBe("1.2s");
  });

  it("renders whole seconds at zero precision (data-first)", () => {
    expect(formatDurationSeconds(1500, 0)).toBe("2s");
  });

  it("renders zero (data-first)", () => {
    expect(formatDurationSeconds(0, 2)).toBe("0.00s");
  });

  it("builds a data-last renderer from precision alone", () => {
    const toTwoDecimals = formatDurationSeconds(2);
    const toOneDecimal = formatDurationSeconds(1);
    expect(toTwoDecimals(1234)).toBe("1.23s");
    expect(toOneDecimal(1234)).toBe("1.2s");
  });

  it("agrees between data-first and data-last arities", () => {
    expect(formatDurationSeconds(2)(1234)).toBe(formatDurationSeconds(1234, 2));
  });
});

describe("cli/Printer tagged logging", () => {
  it.layer(TestConsole.layer, { timeout: "30 seconds" })("prefix", (it) => {
    it.effect(
      "prefixes messages with the tag",
      Effect.fnUntraced(
        function* () {
          const log = makeTaggedLogger("ci");
          yield* log("done");
          const logLines1 = yield* TestConsole.logLines;
          expect(logLines1).toEqual(["[ci] done"]);
        },
        Effect.provideServiceEffect(Console.Console, TestConsole.make)
      )
    );
  });

  it.layer(TestConsole.layer, { timeout: "30 seconds" })("summary", (it) => {
    it.effect(
      "logs record entries as [tag] key=value in insertion order",
      Effect.fnUntraced(
        function* () {
          yield* logTaggedSummary("schema-first", { live_entries: 3, missing_entries: 0 });
          const logLines2 = yield* TestConsole.logLines;
          expect(logLines2).toEqual(["[schema-first] live_entries=3", "[schema-first] missing_entries=0"]);
        },
        Effect.provideServiceEffect(Console.Console, TestConsole.make)
      )
    );
  });
});
