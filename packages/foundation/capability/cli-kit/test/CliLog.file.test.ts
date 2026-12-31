import { assert, describe, it } from "@effect/vitest"
import { assertExitSuccess } from "@effect/vitest/utils"
import * as A from "effect/Array"
import * as Cause from "effect/Cause"
import * as ConfigProvider from "effect/ConfigProvider"
import * as Console from "effect/Console"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as Fiber from "effect/Fiber"
import { identity, pipe } from "effect/Function"
import * as Layer from "effect/Layer"
import * as Option from "effect/Option"
import * as O from "effect/Option"
import * as PlatformError from "effect/PlatformError"
import * as Result from "effect/Result"
import * as S from "effect/Schema"
import * as Scope from "effect/Scope"
import * as Str from "effect/String"
import * as Tracer from "effect/Tracer"
import * as TestClock from "effect/testing/TestClock"

import { CliLog } from "@beep/cli-kit"
import { CliLogFile } from "@beep/cli-kit/CliLog"
import { Audience, CurrentRuntimeEnv, TerminalEnv } from "@beep/runtime-env"
import { MemoryFileSystem } from "@beep/test-runner/MemoryFileSystem"

const Json = S.fromJsonString(S.Unknown)

const decodeLogLevel = S.decodeResult(S.fromJsonString(S.Struct({ level: S.String })))

const LEVEL_ENV = "TOOL_LOG_LEVEL"
const FILE_ENV = "TOOL_LOG_FILE"
const PATH = "/logs/diagnostics.ndjson"

const capturing = () => {
  const out: string[] = []
  const err: string[] = []
  const double: Console.Console = Object.assign(Object.create(console), {
    log: (...args: ReadonlyArray<unknown>) => out.push(pipe(args, A.map(String), A.join(" "))),
    error: (...args: ReadonlyArray<unknown>) => err.push(pipe(args, A.map(String), A.join(" ")))
  })
  return { double, out, err }
}

const deny = PlatformError.systemError({
  _tag: "PermissionDenied",
  module: "FileSystem",
  method: "writeFileString",
  pathOrDescriptor: PATH,
  description: "disk said no"
})

const harness = Effect.fn("harness")(function* (options: {
  readonly file: { readonly envVar: string } | { readonly path: string }
  readonly env?: Record<string, string>
  readonly failFirstAppend?: boolean
  readonly ci?: "github-actions" | "generic"
  readonly faults?: Parameters<typeof MemoryFileSystem.makeSync>[1] extends infer O
    ? NonNullable<O> extends { faults?: infer F }
      ? F
      : never
    : never
}) {
  const faults =
    options.faults ??
    (options.failFirstAppend === true ? { writeFileString: MemoryFileSystem.failTimes(1, deny) } : undefined)
  const handle = MemoryFileSystem.makeSync({}, faults === undefined ? undefined : { faults })
  const { double, out, err } = capturing()
  const layer = CliLog.layer({ envVar: LEVEL_ENV, file: options.file }).pipe(
    Layer.provide(
      Layer.mergeAll(
        Audience.layerTest("agent"),
        TerminalEnv.layerTest(),
        options.ci === undefined ? Layer.empty : CurrentRuntimeEnv.layerTest({ ci: Option.some(options.ci) })
      )
    ),
    Layer.provide(handle.layer)
  )
  const scope = yield* Scope.make()
  const context = yield* Layer.buildWithScope(layer, scope).pipe(
    Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromUnknown(options.env ?? {})),
    Effect.provideService(Console.Console, double)
  )
  return {
    handle,
    out,
    err,
    log: (program: Effect.Effect<void>) =>
      program.pipe(Effect.provideContext(context), Effect.provideService(Console.Console, double)),
    close: Scope.close(scope, Exit.void),
    file: () => handle.volume.text(PATH)
  }
})

const ndjson = (lines: ReadonlyArray<string>) => A.filter(lines, (line) => Str.startsWith("{")(line))
const sinkErrorLines = (lines: ReadonlyArray<string>) =>
  A.filter(lines, (line) => Str.startsWith("diagnostics log file")(line))
const settle = Effect.forEach(Array.from({ length: 50 }), () => Effect.yieldNow, { concurrency: 1 })

const program = Effect.gen(function* () {
  yield* Effect.logDebug("dbg")
  yield* Effect.logError("boom")
})

describe("CliLog.layer file option", () => {
  it.effect("resolves a valid envVar when the path key is explicitly undefined", () =>
    Effect.gen(function* () {
      const file = { path: undefined, envVar: FILE_ENV }
      assert.isTrue(S.is(CliLogFile)(file))
      const h = yield* harness({ file, env: { [LEVEL_ENV]: "error", [FILE_ENV]: PATH } })
      yield* h.log(Effect.logError("from environment"))
      yield* h.close
      assert.isDefined(h.file())
      assert.include(h.file() ?? "", "from environment")
      assert.deepStrictEqual(sinkErrorLines(h.err), [])
    })
  )

  it.effect("both valid keys keep explicit-path precedence before and after the file codec", () =>
    Effect.gen(function* () {
      const original = { path: PATH, envVar: FILE_ENV }
      const encoded = yield* S.encodeEffect(CliLogFile)(original)
      const decoded = yield* S.decodeEffect(CliLogFile)(encoded)
      assert.deepStrictEqual(encoded, { path: PATH })
      assert.deepStrictEqual(decoded, { path: PATH })
      for (const file of [original, decoded]) {
        const h = yield* harness({
          file,
          env: { [LEVEL_ENV]: "error", [FILE_ENV]: "/logs/environment.ndjson" }
        })
        yield* h.log(Effect.logError("explicit path"))
        yield* h.close
        assert.include(h.file() ?? "", "explicit path")
        assert.isFalse(h.handle.volume.has("/logs/environment.ndjson"))
        assert.deepStrictEqual(sinkErrorLines(h.err), [])
      }
    })
  )

  it.effect("traces sink construction as FileSink.make and file writes as FileSink.append", () => {
    let spans: ReadonlyArray<string> = []
    const tracer = Tracer.make({
      span(options) {
        spans = A.append(spans, options.name)
        return Tracer.nativeTracer.span(options)
      }
    })
    const sinkSpans = () => A.filter(spans, (name) => name === "FileSink.make" || name === "FileSink.append")
    return Effect.gen(function* () {
      const h = yield* harness({ file: { path: PATH }, env: { [LEVEL_ENV]: "error" } })
      yield* Effect.gen(function* () {
        assert.deepStrictEqual(sinkSpans(), ["FileSink.make"])
        yield* h.log(Effect.logError("boom"))
      }).pipe(Effect.ensuring(h.close))
      assert.deepStrictEqual(sinkSpans(), ["FileSink.make", "FileSink.append"])
      assert.isDefined(h.file(), "the append span belongs to a file write")
    }).pipe(Effect.withTracer(tracer))
  })

  it("requires FileSystem and Path only when a file is given", () => {
    const without: Layer.Layer<never, never, Audience | TerminalEnv> = CliLog.layer({ envVar: LEVEL_ENV })
    assert.isDefined(without)
    const narrowed = CliLog.layer({ file: { path: PATH } })
    const assignable: typeof narrowed extends Layer.Layer<never, never, Audience | TerminalEnv> ? true : false = false
    assert.isFalse(assignable)
    assert.isDefined(narrowed)
  })

  it.effect("writes the same NDJSON lines as the stderr sink, one per record, and flushes when the scope closes", () =>
    Effect.gen(function* () {
      const h = yield* harness({ file: { path: PATH }, env: { [LEVEL_ENV]: "debug" } })
      yield* h.log(program)
      yield* h.close
      const lines = pipe(
        h.file() ?? "",
        Str.split("\n"),
        A.filter((l) => l !== "")
      )
      assert.strictEqual(lines.length, 2)
      assert.deepStrictEqual(lines, ndjson(h.err), "identical to the stderr line for the same log call, byte for byte")
      assert.deepStrictEqual(
        A.map(lines, (l) => Result.getOrThrowWith(decodeLogLevel(l), identity).level),
        ["DEBUG", "ERROR"]
      )
      assert.isTrue(Str.endsWith("\n")(h.file() ?? ""))
    })
  )

  it.effect("filters by the same level: nothing is written while the diagnostics level is None", () =>
    Effect.gen(function* () {
      const h = yield* harness({ file: { path: PATH } })
      yield* h.log(program)
      yield* h.close
      assert.isUndefined(h.file())
      assert.deepStrictEqual(
        ndjson(h.err),
        [],
        "CliLogger still prints the error plainly; nothing is written as NDJSON"
      )
    })
  )

  it.effect("takes the path from an env var, and does nothing when it is unset", () =>
    Effect.gen(function* () {
      const set = yield* harness({
        file: { envVar: FILE_ENV },
        env: { [LEVEL_ENV]: "error", [FILE_ENV]: PATH }
      })
      yield* set.log(program)
      yield* set.close
      assert.strictEqual(
        pipe(
          set.file() ?? "",
          Str.split("\n"),
          A.filter((l) => l !== "")
        ).length,
        1
      )

      const unset = yield* harness({ file: { envVar: FILE_ENV }, env: { [LEVEL_ENV]: "error" } })
      yield* unset.log(program)
      yield* unset.close
      assert.isFalse(unset.handle.volume.has(PATH))
      assert.deepStrictEqual(sinkErrorLines(unset.err), [])
    })
  )

  it.effect("creates the parent directory", () =>
    Effect.gen(function* () {
      const h = yield* harness({ file: { path: "/deep/er/log.ndjson" }, env: { [LEVEL_ENV]: "error" } })
      yield* h.log(program)
      yield* h.close
      assert.isTrue(h.handle.volume.has("/deep/er/log.ndjson"))
    })
  )

  describe("the failure line is safe to print", () => {
    const ESC = String.fromCharCode(0x1b)
    const workflowControlledPath = `/logs/a${ESC}[31m\n::add-mask::secret\nb ##[error]c.ndjson`
    const hostileFault = PlatformError.systemError({
      _tag: "PermissionDenied",
      module: "FileSystem",
      method: "writeFileString",
      pathOrDescriptor: workflowControlledPath,
      description: `denied${ESC}]8;;x${ESC}\\\n::error::injected`
    })
    const lines = (entries: ReadonlyArray<string>) => A.flatMap(entries, (entry) => Str.split(entry, /\r\n|\r|\n/))
    const failureLines = (err: ReadonlyArray<string>) => {
      const at = O.getOrElse(A.findFirstIndex(err, Str.startsWith("diagnostics log file")), () => -1)
      assert.isAtLeast(at, 0, `control: the failure line was printed\n${A.join(err, "\n")}`)
      return lines([A.getUnsafe(err, at)])
    }

    for (const ci of ["github-actions", undefined] as const) {
      it.effect(
        `${ci ?? "outside Actions"}: no escape, ${ci === undefined ? "the text kept" : "and no workflow command"}`,
        () =>
          Effect.gen(function* () {
            const h = yield* harness({
              file: { envVar: FILE_ENV },
              env: { [LEVEL_ENV]: "debug", [FILE_ENV]: workflowControlledPath },
              faults: { writeFileString: MemoryFileSystem.failTimes(1, hostileFault) },
              ...(ci === undefined ? {} : { ci })
            })
            yield* h.log(Effect.logError("first"))
            let spins = 0
            while (sinkErrorLines(h.err).length === 0 && spins++ < 1000) yield* Effect.yieldNow
            yield* h.close
            const printed = failureLines(h.err)
            for (const line of printed)
              assert.notInclude(line, ESC, Result.getOrThrow(S.encodeUnknownResult(Json)(line)))
            const commands = A.filter(printed, (line) => /^[\s\u0085]*::/.test(line) || Str.includes("##[")(line))
            if (ci === "github-actions") assert.deepStrictEqual(commands, [])
            else assert.isAbove(commands.length, 0, "control: outside Actions the text is not neutralized")
            assert.include(A.join(printed, "\n"), "add-mask", "the text is kept, only made inert")
          })
      )
    }
  })

  describe("the first write error", () => {
    it.effect("prints exactly one stderr line, keeps the program running, and drops later writes", () =>
      Effect.gen(function* () {
        const h = yield* harness({
          file: { path: PATH },
          env: { [LEVEL_ENV]: "debug" },
          failFirstAppend: true
        })
        yield* h.log(Effect.logError("first"))
        let spins = 0
        while (sinkErrorLines(h.err).length === 0 && spins++ < 1000) yield* Effect.yieldNow
        assert.strictEqual(sinkErrorLines(h.err).length, 1, A.join(h.err, "\n"))

        const exit = yield* Effect.exit(
          h.log(
            Effect.gen(function* () {
              yield* Effect.logError("second")
              yield* settle
              yield* Effect.logError("third")
            })
          )
        )
        assertExitSuccess(exit, undefined)
        yield* settle
        yield* h.close

        const errors = sinkErrorLines(h.err)
        assert.strictEqual(errors.length, 1, A.join(errors, "\n"))
        assert.match(
          errors[0] ?? "",
          new RegExp(`^diagnostics log file ${PATH} failed: .*disk said no.*; further file logging disabled$`)
        )
        assert.isFalse(
          h.handle.volume.has(PATH),
          "later lines are dropped, not written: the fault used up its one failure, so the sink disabled itself"
        )
        assert.strictEqual(
          ndjson(h.err).length,
          3,
          "the stderr sink still recorded every record: only the file went away"
        )
      })
    )

    it.effect("lines still queued when the scope closes after the sink disabled itself are discarded silently", () =>
      Effect.gen(function* () {
        const h = yield* harness({
          file: { path: PATH },
          env: { [LEVEL_ENV]: "debug" },
          failFirstAppend: true
        })
        yield* h.log(Effect.logError("first"))
        let spins = 0
        while (sinkErrorLines(h.err).length === 0 && spins++ < 1000) yield* Effect.yieldNow
        yield* h.log(Effect.logError("queued one"))
        yield* h.log(Effect.logError("queued two"))
        yield* h.close
        assert.strictEqual(sinkErrorLines(h.err).length, 1, A.join(h.err, "\n"))
        assert.isFalse(h.handle.volume.has(PATH), "lines queued after the failure never drain before the scope closes")
      })
    )
  })

  describe("a failing filesystem", () => {
    it.effect("describes failed file writes without losing stderr logging", () =>
      Effect.gen(function* () {
        for (const [cause, message] of [
          [Cause.die(404), "404"],
          [Cause.die({ toString: 1 }), "unprintable filesystem error"],
          [Cause.interrupt(), "All fibers interrupted without error"],
          [Cause.empty, "Empty cause"]
        ] as const) {
          const h = yield* harness({
            file: { path: PATH },
            env: { [LEVEL_ENV]: "debug" },
            faults: { writeFileString: () => Effect.failCause(cause) }
          })
          yield* h.log(Effect.logError("first"))
          yield* settle
          yield* h.close
          assert.deepStrictEqual(sinkErrorLines(h.err), [
            `diagnostics log file ${PATH} failed: ${message}; further file logging disabled`
          ])
          assert.strictEqual(ndjson(h.err).length, 1)
        }
      })
    )

    it.effect("a write that never completes cannot hang scope close: it returns within the bound", () =>
      Effect.gen(function* () {
        const h = yield* harness({
          file: { path: PATH },
          env: { [LEVEL_ENV]: "debug" },
          faults: { writeFileString: () => Effect.never }
        })
        yield* h.log(Effect.logError("first"))
        yield* settle
        const closing = yield* Effect.forkChild(h.close)
        yield* TestClock.adjust("10 seconds")
        yield* Fiber.join(closing)
        assert.deepStrictEqual(sinkErrorLines(h.err), [], "giving up on a hung filesystem prints no error line")
      })
    )

    it.effect("a DEFECT in the drain is treated like a write error: one line, then disabled", () =>
      Effect.gen(function* () {
        const h = yield* harness({
          file: { path: PATH },
          env: { [LEVEL_ENV]: "debug" },
          faults: { writeFileString: MemoryFileSystem.die(new Error("disk exploded")) }
        })
        yield* h.log(Effect.logError("first"))
        let spins = 0
        while (sinkErrorLines(h.err).length === 0 && spins++ < 1000) yield* Effect.yieldNow
        yield* h.log(Effect.logError("second"))
        yield* settle
        yield* h.close
        assert.strictEqual(sinkErrorLines(h.err).length, 1, A.join(h.err, "\n"))
        assert.match(sinkErrorLines(h.err)[0] ?? "", /failed: .*disk exploded.*; further file logging disabled$/)
        assert.isFalse(h.handle.volume.has(PATH))
      })
    )

    it.effect("a makeDirectory failure is one line, then disabled", () =>
      Effect.gen(function* () {
        const h = yield* harness({
          file: { path: "/locked/dir/log.ndjson" },
          env: { [LEVEL_ENV]: "debug" },
          faults: { makeDirectory: MemoryFileSystem.failTimes(1, deny) }
        })
        yield* h.log(Effect.logError("first"))
        let spins = 0
        while (sinkErrorLines(h.err).length === 0 && spins++ < 1000) yield* Effect.yieldNow
        yield* h.log(Effect.logError("second"))
        yield* settle
        yield* h.close
        assert.strictEqual(sinkErrorLines(h.err).length, 1, A.join(h.err, "\n"))
        assert.isFalse(h.handle.volume.has("/locked/dir/log.ndjson"))
      })
    )
  })

  it.effect("creates the parent directory once, on the first batch, not on every batch", () =>
    Effect.gen(function* () {
      let made = 0
      const h = yield* harness({
        file: { path: "/deep/er/log.ndjson" },
        env: { [LEVEL_ENV]: "debug" },
        faults: {
          makeDirectory: () => {
            made++
            return undefined
          }
        }
      })
      yield* h.log(Effect.logError("first"))
      let spins = 0
      while (!h.handle.volume.has("/deep/er/log.ndjson") && spins++ < 1000) yield* Effect.yieldNow
      yield* h.log(Effect.logError("second"))
      yield* settle
      yield* h.log(Effect.logError("third"))
      yield* h.close
      assert.strictEqual(made, 1)
      assert.strictEqual(
        pipe(
          h.handle.volume.text("/deep/er/log.ndjson") ?? "",
          Str.split("\n"),
          A.filter((l) => l !== "")
        ).length,
        3
      )
    })
  )
})
