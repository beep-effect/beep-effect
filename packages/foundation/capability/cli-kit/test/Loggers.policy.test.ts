import { assert, describe, it } from "@effect/vitest"
import * as A from "effect/Array"
import * as Cause from "effect/Cause"
import * as Console from "effect/Console"
import * as Effect from "effect/Effect"
import { pipe } from "effect/Function"
import * as Layer from "effect/Layer"
import * as Logger from "effect/Logger"
import * as O from "effect/Option"
import * as P from "effect/Predicate"
import * as Result from "effect/Result"
import * as S from "effect/Schema"
import * as Str from "effect/String"
import * as Tracer from "effect/Tracer"

import { CliLog, CliLogger } from "@beep/cli-kit"
import { provideBuilt } from "@beep/cli-kit/internal/provideBuilt"
import { Audience, CurrentRuntimeEnv, TerminalEnv } from "@beep/runtime-env"

import { commandLines, isCommand } from "./helpers/runnerCommands.ts"

const arrayJoinPart = (part: unknown): string => (P.isNullish(part) ? "" : String(part))

const Json = S.fromJsonString(S.Unknown)

const ESC = String.fromCharCode(0x1b)
const BEL = String.fromCharCode(7)
const ZWSP = String.fromCodePoint(0x200b)

const capturing = () => {
  const out: string[] = []
  const err: string[] = []
  const double: Console.Console = Object.assign(Object.create(console), {
    log: (...args: ReadonlyArray<unknown>) => out.push(pipe(args, A.map(String), A.join(" "))),
    error: (...args: ReadonlyArray<unknown>) => err.push(pipe(args, A.map(String), A.join(" ")))
  })
  return { double, out, err }
}

type Ci = "github-actions" | "generic" | "absent"

const runtime = (ci: Ci) => (ci === "absent" ? Layer.empty : CurrentRuntimeEnv.layerTest({ ci: O.some(ci) }))

const plain = Effect.fn("plain")(function* (
  program: Effect.Effect<void>,
  ci: Ci = "absent",
  options: Parameters<typeof CliLogger.layer>[0] = {}
) {
  const { double, err } = capturing()
  yield* program.pipe(
    provideBuilt(runtime(ci)),
    provideBuilt(CliLogger.layer(options)),
    Effect.provideService(Console.Console, double)
  )
  return err
})

const diagnostics = Effect.fn("diagnostics")(function* (
  program: Effect.Effect<void>,
  format: "json" | "pretty",
  ci: Ci,
  audience: "human" | "agent" = "human",
  extraLoggers: ReadonlyArray<Logger.Logger<unknown, void>> = []
) {
  const { double, err } = capturing()
  const terminal = TerminalEnv.layerTest({ stderr: { isTerminal: true, color: "truecolor" } })
  yield* program.pipe(
    provideBuilt(runtime(ci)),
    provideBuilt(
      CliLog.layer({ format, level: "Debug", plainLogger: false, extraLoggers }).pipe(
        Layer.provide(Layer.mergeAll(terminal, Audience.layerTest(audience)))
      )
    ),
    Effect.provideService(Console.Console, double)
  )
  return err
})

const HOSTILE = `x\r::error::injected\nprefix ##[add-mask]secret ${ESC}[31mred${ESC}[0m ${ESC}]8;;http://evil${BEL}y`

describe("CliLogger sanitises and, under GitHub Actions, neutralizes", () => {
  it.effect("keeps stderr active for ended and external spans without calling inherited loggers", () =>
    Effect.gen(function* () {
      const events: Array<string> = []
      const ended = yield* Effect.useSpan("cli.closed", (span) => {
        span.event = (name) => {
          events.push(name)
        }
        return Effect.succeed(span)
      })
      assert.strictEqual(ended.status._tag, "Ended")
      const external = Tracer.externalSpan({ traceId: "trace-id", spanId: "span-id" })
      const inherited = Logger.make<unknown, void>(() => {
        events.push("inherited")
      })
      const program = Effect.gen(function* () {
        yield* Effect.logError("after close").pipe(Effect.withParentSpan(ended))
        yield* Effect.logError("external").pipe(Effect.withParentSpan(external))
      })
      const lines = yield* plain(program).pipe(provideBuilt(Logger.layer([inherited])))
      assert.deepStrictEqual(lines, ["after close", "external"])
      assert.deepStrictEqual(events, [])
    })
  )

  it.effect("records one level-only event per CLI log without forwarding messages, annotations or causes", () =>
    Effect.gen(function* () {
      const events: Array<unknown> = []
      const tracer = Tracer.make({
        span(options) {
          const span = new Tracer.NativeSpan(options)
          span.event = (name, _time, attributes) => {
            events.push([name, attributes])
          }
          return span
        }
      })
      const program = Effect.logError("private message", Cause.fail("private cause")).pipe(
        Effect.annotateLogs("input", "private input"),
        Effect.withSpan("cli.test"),
        Effect.withTracer(tracer)
      )
      const ordinary = yield* plain(program)
      const formatted = yield* diagnostics(program, "json", "absent", "human", [Logger.tracerLogger])
      assert.strictEqual(ordinary.length, 1)
      assert.strictEqual(formatted.length, 1)
      assert.deepStrictEqual(events, [
        ["cli.log", { "effect.logLevel": "Error" }],
        ["cli.log", { "effect.logLevel": "Error" }]
      ])
    })
  )
  it.effect("an agent or human gets no escape, BEL or carriage return from Effect.logError", () =>
    Effect.gen(function* () {
      const err = yield* plain(Effect.logError(`${ESC}[31mx${ESC}[0m`))
      assert.deepStrictEqual(err, ["x"])
      const plain1 = yield* plain(Effect.logError(HOSTILE))
      const text = A.join(plain1, "\n")
      assert.notInclude(text, ESC)
      assert.notInclude(text, BEL)
      assert.notInclude(text, "evil")
      assert.include(text, "injected", "the text itself is kept")
    })
  )

  it.effect("under GitHub Actions no line is a command to either runner parser", () =>
    Effect.gen(function* () {
      for (const text of [
        HOSTILE,
        "x\n::error::y",
        "prefix ##[error]y",
        "a\r::add-mask::z",
        "b\r\n  ##[stop-commands]t"
      ]) {
        const err = yield* plain(Effect.logError(text), "github-actions")
        assert.deepStrictEqual(
          commandLines(A.join(err, "\n")),
          [],
          Result.getOrThrow(S.encodeUnknownResult(Json)(text))
        )
        assert.isAbove(err.length, 0)
      }
    })
  )

  it.effect(
    "outside GitHub Actions the text is left alone: no zero-width space, the command lines are still there",
    () =>
      Effect.gen(function* () {
        for (const ci of ["absent", "generic"] as const) {
          const err = yield* plain(Effect.logError("x\n::error::y ##[z]"), ci)
          assert.notInclude(A.join(err, "\n"), ZWSP, ci)
          assert.strictEqual(commandLines(A.join(err, "\n")).length, 1, ci)
        }
      })
  )

  it.effect("an ordinary line and a bare ## are untouched, even under Actions", () =>
    Effect.gen(function* () {
      const plain2 = yield* plain(Effect.log("synced 3 repos", "## Heading"), "github-actions")
      assert.deepStrictEqual(plain2, ["synced 3 repos ## Heading"])
    })
  )

  it.effect("a custom render receives sanitised string input and owns its own output", () =>
    Effect.gen(function* () {
      const painted = (m: unknown) =>
        `${ESC}[1m${String(A.isArray(m) ? A.join(A.map(m, arrayJoinPart), " ") : m)}${ESC}[22m`
      const err = yield* plain(Effect.logError(`${ESC}[31mhostile${ESC}[0m`), "absent", { render: painted })
      assert.deepStrictEqual(err, [`${ESC}[1mhostile${ESC}[22m`])
    })
  )

  it.effect("a custom render's lines are still neutralized under Actions", () =>
    Effect.gen(function* () {
      const err = yield* plain(Effect.logError("fine"), "github-actions", { render: () => "::add-mask::from-render" })
      assert.deepStrictEqual(commandLines(A.join(err, "\n")), [])
    })
  )
})

describe("CliLog's pretty line sanitises and neutralizes", () => {
  it.effect("the message, and an error cause, carry no escape, whatever the audience", () =>
    Effect.gen(function* () {
      for (const audience of ["human", "agent"] as const) {
        const err = yield* diagnostics(
          Effect.logError(HOSTILE, new Error(`cause ${ESC}[2Jboom`)),
          "pretty",
          "absent",
          audience
        )
        const text = A.join(err, "\n")
        assert.notInclude(
          text,
          `${ESC}[31mred`,
          "the kit paints the level itself; nothing the message carried survives"
        )
        assert.notInclude(text, `${ESC}]8`)
        assert.notInclude(text, `${ESC}[2J`)
        assert.notInclude(text, BEL)
        assert.notInclude(text, "evil")
        assert.include(text, "injected")
      }
    })
  )

  it.effect("under GitHub Actions no pretty line is a command", () =>
    Effect.gen(function* () {
      for (const text of [HOSTILE, "x\n::error::y", "prefix ##[error]y", "a\r\n::add-mask::z"]) {
        const err = yield* diagnostics(Effect.logError(text), "pretty", "github-actions")
        assert.deepStrictEqual(
          commandLines(A.join(err, "\n")),
          [],
          Result.getOrThrow(S.encodeUnknownResult(Json)(text))
        )
        assert.isAbove(err.length, 0)
      }
    })
  )

  it.effect("outside Actions the pretty text is untouched by neutralizing", () =>
    Effect.gen(function* () {
      const err = yield* diagnostics(Effect.logError("x\n::error::y"), "pretty", "generic")
      assert.notInclude(A.join(err, "\n"), ZWSP)
      assert.isAbove(commandLines(A.join(err, "\n")).length, 0)
    })
  )
})

describe("CliLog's NDJSON: a runner can read ##[ out of a JSON string too", () => {
  const parsed = (line: string) => Result.getOrThrow(S.decodeResult(MessageRecord)(line))

  it.effect("under Actions no NDJSON line is a command, and the message decodes back to exactly what was logged", () =>
    Effect.gen(function* () {
      for (const text of ["prefix ##[add-mask]secret", "x\n::error::y ##[stop-commands]t", "a ##[b] c ##[d]"]) {
        const err = yield* diagnostics(Effect.logError(text), "json", "github-actions")
        const lines = A.filter(err, (line) => Str.startsWith("{")(line))
        assert.strictEqual(lines.length, 1, Result.getOrThrow(S.encodeUnknownResult(Json)(err)))
        assert.isFalse(isCommand(lines[0] ?? ""), `the legacy parser finds ##[ anywhere: ${lines[0]}`)
        assert.strictEqual(parsed(lines[0] ?? "").message, text, "lossless: the JSON decodes to the same text")
      }
    })
  )

  it.effect("outside Actions the NDJSON line is exactly what JSON.stringify gives", () =>
    Effect.gen(function* () {
      const err = yield* diagnostics(Effect.logError("prefix ##[add-mask]secret"), "json", "absent")
      const line = O.getOrElse(A.findFirst(err, Str.startsWith("{")), () => "")
      assert.include(line, "##[add-mask]")
      assert.strictEqual(parsed(line).message, "prefix ##[add-mask]secret")
    })
  )

  it.effect("a control character in a message is already escaped by JSON, so the line has none", () =>
    Effect.gen(function* () {
      const err = yield* diagnostics(Effect.logError(`a${ESC}[31mb\r\n`), "json", "github-actions")
      const line = O.getOrElse(A.findFirst(err, Str.startsWith("{")), () => "")
      assert.notInclude(line, ESC)
      assert.notInclude(line, "\r")
    })
  )
})

const MessageRecord = S.fromJsonString(S.Struct({ message: S.Unknown }))
