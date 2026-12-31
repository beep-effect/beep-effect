import * as NodeURL from "node:url"

import { NodeCrypto, NodeServices } from "@effect/platform-node"
import { beforeEach, describe, expect, it } from "@effect/vitest"
import { assertNone, assertSome } from "@effect/vitest/utils"
import * as A from "effect/Array"
import * as Cause from "effect/Cause"
import * as Console from "effect/Console"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as Layer from "effect/Layer"
import * as MutableRef from "effect/MutableRef"
import * as O from "effect/Option"
import * as Runtime from "effect/Runtime"
import * as Str from "effect/String"

import { CliRuntime } from "@beep/cli-kit/CliRuntime"
import { CliReportedExit } from "@beep/repo-cli-kit/cli/ExitCodeError"
import { drainThenExit } from "@beep/repo-cli-kit/cli/ExitDrain"
import { renderCliFailure } from "@beep/repo-cli-kit/cli/FailureRendering"
import {
  ProcessStreamName,
  StreamWriteFailure,
  drainProcessStreams,
  noteProcessStreamWriteFailure,
  resetProcessStreamStateForTesting,
  streamConsole,
  writeBestEffortLine
} from "@beep/repo-cli-kit/cli/Stdout"
import * as StepExec from "@beep/repo-cli-kit/process/StepExec"
import { P } from "@beep/utils"

type WriteFn = typeof process.stdout.write
type WriteCallback = (error?: Error | null) => void

const captureStreams = <A>(
  run: () => A,
  options: {
    readonly stdoutWrite?: (chunk: string | Uint8Array, callback: WriteCallback) => boolean
    readonly stderrWrite?: (chunk: string | Uint8Array, callback: WriteCallback) => boolean
  } = {}
): { readonly result: A; readonly stdout: ReadonlyArray<string>; readonly stderr: ReadonlyArray<string> } => {
  const stdout: Array<string> = []
  const stderr: Array<string> = []
  const decodeOut = new TextDecoder()
  const decodeErr = new TextDecoder()
  const originalOut = process.stdout.write
  const originalErr = process.stderr.write
  process.stdout.write = ((chunk: string | Uint8Array, callback?: WriteCallback) => {
    stdout.push(P.isString(chunk) ? chunk : decodeOut.decode(chunk, { stream: true }))
    if (options.stdoutWrite !== undefined && callback !== undefined) {
      return options.stdoutWrite(chunk, callback)
    }
    callback?.()
    return true
  }) as WriteFn
  process.stderr.write = ((chunk: string | Uint8Array, callback?: WriteCallback) => {
    stderr.push(P.isString(chunk) ? chunk : decodeErr.decode(chunk, { stream: true }))
    if (options.stderrWrite !== undefined && callback !== undefined) {
      return options.stderrWrite(chunk, callback)
    }
    callback?.()
    return true
  }) as WriteFn
  try {
    return { result: run(), stdout, stderr }
  } finally {
    process.stdout.write = originalOut
    process.stderr.write = originalErr
    const outTail = decodeOut.decode()
    if (Str.isNonEmpty(outTail)) {
      stdout.push(outTail)
    }
    const errTail = decodeErr.decode()
    if (Str.isNonEmpty(errTail)) {
      stderr.push(errTail)
    }
  }
}

describe("stream console", () => {
  beforeEach(resetProcessStreamStateForTesting)

  it("accepts a teardown notice on the preferred stream, including backpressure", () => {
    const originalOut = process.stdout.write
    const originalErr = process.stderr.write
    const preferred = A.empty<string>()
    const fallback = A.empty<string>()
    process.stderr.write = (line: string | Uint8Array) => {
      preferred.push(String(line))
      return false
    }
    process.stdout.write = (line: string | Uint8Array) => {
      fallback.push(String(line))
      return true
    }
    try {
      expect(writeBestEffortLine(process.stderr, process.stdout, "notice\n")).toBe(true)
      expect(preferred).toEqual(["notice\n"])
      expect(fallback).toEqual([])
    } finally {
      process.stdout.write = originalOut
      process.stderr.write = originalErr
    }
  })

  it("falls back for teardown notices when the preferred stream throws", () => {
    const originalOut = process.stdout.write
    const originalErr = process.stderr.write
    const fallback = A.empty<string>()
    process.stderr.write = () => {
      throw new Error("dead stderr")
    }
    process.stdout.write = (line: string | Uint8Array) => {
      fallback.push(String(line))
      return true
    }
    try {
      expect(writeBestEffortLine(process.stderr, process.stdout, "notice\n")).toBe(true)
      expect(fallback).toEqual(["notice\n"])
    } finally {
      process.stdout.write = originalOut
      process.stderr.write = originalErr
    }
  })

  it("returns false when both teardown streams throw", () => {
    const originalOut = process.stdout.write
    const originalErr = process.stderr.write
    process.stderr.write = () => {
      throw new Error("dead stderr")
    }
    process.stdout.write = () => {
      throw new Error("dead stdout")
    }
    try {
      expect(writeBestEffortLine(process.stderr, process.stdout, "notice\n")).toBe(false)
    } finally {
      process.stdout.write = originalOut
      process.stderr.write = originalErr
    }
  })

  for (const stream of ProcessStreamName.literals) {
    it(`records only the first external ${stream} failure and drains its sibling marker`, () => {
      const failure = MutableRef.make<O.Option<StreamWriteFailure>>(O.none())
      const drained = MutableRef.make(false)
      const callback = MutableRef.make<O.Option<WriteCallback>>(O.none())
      const holdMarker = (_chunk: string | Uint8Array, onWritten: WriteCallback): boolean => {
        MutableRef.set(callback, O.some(onWritten))
        return true
      }
      const { stdout, stderr } = captureStreams(
        () => {
          noteProcessStreamWriteFailure(stream, "first")
          noteProcessStreamWriteFailure(stream, "second")
          drainProcessStreams((value) => {
            MutableRef.set(failure, value)
            MutableRef.set(drained, true)
          })
          expect(MutableRef.get(drained)).toBe(false)
          callback.pipe(MutableRef.get, O.getOrThrow)()
          expect(MutableRef.get(drained)).toBe(true)
        },
        stream === "stdout" ? { stderrWrite: holdMarker } : { stdoutWrite: holdMarker }
      )
      expect(stream === "stdout" ? stdout : stderr).toEqual([])
      expect(stream === "stdout" ? stderr : stdout).toEqual([
        `[beep-cli] ${stream} write failed: first; later ${stream} lines are dropped\n`
      ])
      assertSome(MutableRef.get(failure), StreamWriteFailure.make({ stream, message: "first", droppedLines: 1 }))
    })
  }

  it("exits without a report when both streams drained", () => {
    const drained = MutableRef.make(0)
    const { stdout, stderr } = captureStreams(() =>
      drainThenExit({ label: "beep-ci", code: 0, onDrained: () => MutableRef.update(drained, (count) => count + 1) })
    )
    expect(MutableRef.get(drained)).toBe(1)
    expect([...stdout, ...stderr]).toEqual([])
  })

  for (const stream of ProcessStreamName.literals) {
    it(`reports dropped ${stream} lines on the other stream, then exits`, () => {
      const drained = MutableRef.make(0)
      const { stdout, stderr } = captureStreams(() => {
        noteProcessStreamWriteFailure(stream, "EPIPE")
        drainThenExit({ label: "beep-ci", code: 3, onDrained: () => MutableRef.update(drained, (count) => count + 1) })
      })
      expect(MutableRef.get(drained)).toBe(1)
      expect(stream === "stdout" ? stdout : stderr).toEqual([])
      expect(stream === "stdout" ? stderr : stdout).toEqual([
        `[beep-cli] ${stream} write failed: EPIPE; later ${stream} lines are dropped\n`,
        `[beep-ci] exiting with code 3; ${stream} write failed: EPIPE; 1 line(s) dropped\n`
      ])
    })
  }

  it("keeps the first failure when an in-flight stdout chunk errors after another writer latched the stream", () => {
    const failure = MutableRef.make<O.Option<StreamWriteFailure>>(O.none())
    const held = MutableRef.make<O.Option<WriteCallback>>(O.none())
    const { stderr } = captureStreams(
      () => {
        streamConsole.log("in flight")
        noteProcessStreamWriteFailure("stdout", "first")
        held.pipe(MutableRef.get, O.getOrThrow)(new Error("second"))
        drainProcessStreams((value) => MutableRef.set(failure, value))
      },
      {
        stdoutWrite: (_chunk, onWritten) => {
          MutableRef.set(held, O.some(onWritten))
          return true
        }
      }
    )
    expect(
      stderr,
      "one marker naming the first failure, though a JSON payload noted EPIPE while the console chunk was pending"
    ).toEqual(["[beep-cli] stdout write failed: first; later stdout lines are dropped\n"])
    assertSome(
      MutableRef.get(failure),
      StreamWriteFailure.make({ stream: "stdout", message: "first", droppedLines: 2 })
    )
  })

  it("aborts a line and drops later stdout lines after a write error", () => {
    const drained = MutableRef.make(false)
    const failure = MutableRef.make<O.Option<StreamWriteFailure>>(O.none())
    const { stdout, stderr } = captureStreams(
      () => {
        streamConsole.log(Str.repeat(100 * 1024)("a"))
        streamConsole.log("later one")
        streamConsole.log("later two")
        streamConsole.error("stderr survives")
        drainProcessStreams((value) => {
          MutableRef.set(drained, true)
          MutableRef.set(failure, value)
        })
        expect(MutableRef.get(drained)).toBe(true)
      },
      {
        stdoutWrite: (_chunk, callback) => {
          callback(new Error("EPIPE"))
          return false
        }
      }
    )
    expect(stdout).toHaveLength(1)
    expect(new TextEncoder().encode(O.getOrThrow(A.head(stdout))).byteLength).toBeLessThanOrEqual(8192)
    expect(stderr).toEqual([
      "[beep-cli] stdout write failed: EPIPE; later stdout lines are dropped\n",
      "stderr survives\n"
    ])
    assertSome(
      MutableRef.get(failure),
      StreamWriteFailure.make({
        stream: "stdout",
        message: "EPIPE",
        droppedLines: 3
      })
    )
  })

  it("signals a stderr write error on stdout and drops later stderr lines", () => {
    const failure = MutableRef.make<O.Option<StreamWriteFailure>>(O.none())
    const { stdout, stderr } = captureStreams(
      () => {
        streamConsole.error("a")
        streamConsole.error("b")
        streamConsole.log("stdout survives")
        drainProcessStreams((value) => MutableRef.set(failure, value))
      },
      {
        stderrWrite: (_chunk, callback) => {
          callback(new Error("EPIPE"))
          return false
        }
      }
    )
    expect(stdout).toEqual([
      "[beep-cli] stderr write failed: EPIPE; later stderr lines are dropped\n",
      "stdout survives\n"
    ])
    expect(stderr).toEqual(["a\n"])
    assertSome(
      MutableRef.get(failure),
      StreamWriteFailure.make({ stream: "stderr", message: "EPIPE", droppedLines: 2 })
    )
  })

  it("stays silent when both streams have failed", () => {
    const failure = MutableRef.make<O.Option<StreamWriteFailure>>(O.none())
    const failWrite = (_chunk: string | Uint8Array, callback: WriteCallback): boolean => {
      callback(new Error("EPIPE"))
      return false
    }
    const { stdout, stderr } = captureStreams(
      () => {
        streamConsole.log("a")
        streamConsole.error("b")
        drainProcessStreams((value) => MutableRef.set(failure, value))
      },
      { stdoutWrite: failWrite, stderrWrite: failWrite }
    )
    expect(stdout).toEqual(["a\n"])
    expect(stderr).toEqual(["[beep-cli] stdout write failed: EPIPE; later stdout lines are dropped\n"])
    assertSome(
      MutableRef.get(failure),
      StreamWriteFailure.make({ stream: "stdout", message: "EPIPE", droppedLines: 1 })
    )
  })

  it("drops a line queued behind the failing line", () => {
    const callback = MutableRef.make<O.Option<WriteCallback>>(O.none())
    const failure = MutableRef.make<O.Option<StreamWriteFailure>>(O.none())
    const { stdout, stderr } = captureStreams(
      () => {
        streamConsole.log(Str.repeat(100 * 1024)("a"))
        streamConsole.log("queued")
        O.getOrThrow(MutableRef.get(callback))(new Error("EPIPE"))
        drainProcessStreams((value) => MutableRef.set(failure, value))
      },
      {
        stdoutWrite: (_chunk, onWritten) => {
          MutableRef.set(callback, O.some(onWritten))
          return false
        }
      }
    )
    expect(stdout).toEqual([Str.repeat(8192)("a")])
    expect(stderr).toEqual(["[beep-cli] stdout write failed: EPIPE; later stdout lines are dropped\n"])
    assertSome(
      MutableRef.get(failure),
      StreamWriteFailure.make({ stream: "stdout", message: "EPIPE", droppedLines: 2 })
    )
  })

  it("treats a synchronous write throw as a write error", () => {
    const drained = MutableRef.make(false)
    const failure = MutableRef.make<O.Option<StreamWriteFailure>>(O.none())
    const { stdout, stderr } = captureStreams(
      () => {
        streamConsole.log(Str.repeat(100 * 1024)("a"))
        streamConsole.log("later one")
        streamConsole.log("later two")
        streamConsole.error("stderr survives")
        drainProcessStreams((value) => {
          MutableRef.set(drained, true)
          MutableRef.set(failure, value)
        })
        expect(MutableRef.get(drained)).toBe(true)
      },
      {
        stdoutWrite: () => {
          throw new Error("boom")
        }
      }
    )
    expect(stdout).toHaveLength(1)
    expect(new TextEncoder().encode(O.getOrThrow(A.head(stdout))).byteLength).toBeLessThanOrEqual(8192)
    expect(stderr).toEqual([
      "[beep-cli] stdout write failed: boom; later stdout lines are dropped\n",
      "stderr survives\n"
    ])
    assertSome(
      MutableRef.get(failure),
      StreamWriteFailure.make({
        stream: "stdout",
        message: "boom",
        droppedLines: 3
      })
    )
  })

  it("does not enqueue a marker onto stderr when stderr failed first", () => {
    const failure = MutableRef.make<O.Option<StreamWriteFailure>>(O.none())
    const failWrite = (_chunk: string | Uint8Array, callback: WriteCallback): boolean => {
      callback(new Error("EPIPE"))
      return false
    }
    const { stdout, stderr } = captureStreams(
      () => {
        streamConsole.error("a")
        streamConsole.log("b")
        drainProcessStreams((value) => MutableRef.set(failure, value))
      },
      { stdoutWrite: failWrite, stderrWrite: failWrite }
    )
    expect(stderr).toEqual(["a\n"])
    expect(stdout).toEqual(["[beep-cli] stderr write failed: EPIPE; later stderr lines are dropped\n"])
    assertSome(
      MutableRef.get(failure),
      StreamWriteFailure.make({ stream: "stdout", message: "EPIPE", droppedLines: 2 })
    )
  })

  it("ignores a late callback after a non-Error synchronous throw", () => {
    const callback = MutableRef.make<O.Option<WriteCallback>>(O.none())
    const failure = MutableRef.make<O.Option<StreamWriteFailure>>(O.none())
    const continuations = MutableRef.make(0)
    const { stdout, stderr } = captureStreams(
      () => {
        streamConsole.log("aborted")
        drainProcessStreams((value) => {
          MutableRef.incrementAndGet(continuations)
          MutableRef.set(failure, value)
        })
        O.getOrThrow(MutableRef.get(callback))(new Error("late error"))
      },
      {
        stdoutWrite: (_chunk, onWritten) => {
          MutableRef.set(callback, O.some(onWritten))
          throw "boom"
        }
      }
    )
    expect(stdout).toEqual(["aborted\n"])
    expect(stderr).toEqual(["[beep-cli] stdout write failed: boom; later stdout lines are dropped\n"])
    expect(MutableRef.get(continuations)).toBe(1)
    assertSome(MutableRef.get(failure), StreamWriteFailure.make({ stream: "stdout", message: "boom", droppedLines: 1 }))
  })

  it("settles stream writes for Effect causes and unprintable throws", () => {
    for (const [failure, message] of [
      [Cause.fail("write rejected"), Cause.pretty(Cause.fail("write rejected"))],
      [{ toString: null }, "Unknown stream write failure"]
    ] as const) {
      resetProcessStreamStateForTesting()
      const drains: Array<O.Option<StreamWriteFailure>> = []
      const { stderr } = captureStreams(
        () => {
          streamConsole.log("aborted")
          drainProcessStreams((result) => {
            drains.push(result)
          })
        },
        {
          stdoutWrite: () => {
            throw failure
          }
        }
      )
      expect(stderr).toEqual([`[beep-cli] stdout write failed: ${message}; later stdout lines are dropped\n`])
      expect(drains).toEqual([O.some(StreamWriteFailure.make({ stream: "stdout", message, droppedLines: 1 }))])
    }
  })

  it("settles only once when a write completes then throws", () => {
    const continuations = MutableRef.make(0)
    const failure = MutableRef.make<O.Option<StreamWriteFailure>>(O.none())
    const { stdout, stderr } = captureStreams(
      () => {
        streamConsole.log("completed")
        streamConsole.log("after")
        drainProcessStreams((value) => {
          MutableRef.incrementAndGet(continuations)
          MutableRef.set(failure, value)
        })
      },
      {
        stdoutWrite: (_chunk, callback) => {
          callback()
          throw new Error("after completion")
        }
      }
    )
    expect(stdout).toEqual(["completed\n", "after\n"])
    expect(stderr).toEqual([])
    expect(MutableRef.get(continuations)).toBe(1)
    failure.pipe(MutableRef.get, assertNone)
  })

  it("keeps the first failure when the callback errors and the write then throws", () => {
    const failure = MutableRef.make<O.Option<StreamWriteFailure>>(O.none())
    const { stdout, stderr } = captureStreams(
      () => {
        streamConsole.log("aborted")
        streamConsole.log("after")
        drainProcessStreams((value) => MutableRef.set(failure, value))
      },
      {
        stdoutWrite: (_chunk, callback) => {
          callback(new Error("first"))
          throw new Error("second")
        }
      }
    )
    expect(stdout).toEqual(["aborted\n"])
    expect(stderr).toEqual(["[beep-cli] stdout write failed: first; later stdout lines are dropped\n"])
    assertSome(
      MutableRef.get(failure),
      StreamWriteFailure.make({ stream: "stdout", message: "first", droppedLines: 2 })
    )
  })

  it("settles each synchronous write behaviour according to its first result", () => {
    const cases: ReadonlyArray<{
      readonly tag: string
      readonly write: (chunk: string | Uint8Array, callback: WriteCallback) => boolean
      readonly failure: O.Option<StreamWriteFailure>
    }> = [
      {
        tag: "ok",
        write: (_chunk, callback) => {
          callback()
          return true
        },
        failure: O.none()
      },
      {
        tag: "err",
        write: (_chunk, callback) => {
          callback(new Error("first"))
          return false
        },
        failure: StreamWriteFailure.makeOption({ stream: "stdout", message: "first", droppedLines: 1 })
      },
      {
        tag: "throw",
        write: () => {
          throw new Error("first")
        },
        failure: StreamWriteFailure.makeOption({ stream: "stdout", message: "first", droppedLines: 1 })
      },
      {
        tag: "ok-then-throw",
        write: (_chunk, callback) => {
          callback()
          throw new Error("second")
        },
        failure: O.none()
      },
      {
        tag: "err-then-throw",
        write: (_chunk, callback) => {
          callback(new Error("first"))
          throw new Error("second")
        },
        failure: StreamWriteFailure.makeOption({ stream: "stdout", message: "first", droppedLines: 1 })
      }
    ]
    for (const testCase of cases) {
      resetProcessStreamStateForTesting()
      const continuations = MutableRef.make(0)
      const { stdout, stderr } = captureStreams(
        () => {
          streamConsole.log(testCase.tag)
          drainProcessStreams((failure) => {
            MutableRef.incrementAndGet(continuations)
            O.match(testCase.failure, {
              onNone: () => assertNone(failure),
              onSome: (expected) => assertSome(failure, expected)
            })
          })
        },
        { stdoutWrite: testCase.write }
      )
      expect(stdout).toEqual([`${testCase.tag}\n`])
      expect(stderr).toEqual(
        O.match(testCase.failure, {
          onNone: () => [],
          onSome: ({ message }) => [`[beep-cli] stdout write failed: ${message}; later stdout lines are dropped\n`]
        })
      )
      expect(MutableRef.get(continuations)).toBe(1)
    }
  })

  it("ignores a double completion callback", () => {
    const continuations = MutableRef.make(0)
    const { stdout, stderr } = captureStreams(
      () => {
        streamConsole.log("first")
        streamConsole.log("second")
        streamConsole.log("third")
        drainProcessStreams((failure) => {
          MutableRef.incrementAndGet(continuations)
          assertNone(failure)
        })
      },
      {
        stdoutWrite: (_chunk, callback) => {
          callback()
          callback()
          return true
        }
      }
    )
    expect(stdout).toEqual(["first\n", "second\n", "third\n"])
    expect(stderr).toEqual([])
    expect(MutableRef.get(continuations)).toBe(1)
  })

  it("waits for a pending callback instead of timing out", () => {
    const callback = MutableRef.make<O.Option<WriteCallback>>(O.none())
    const drained = MutableRef.make(false)
    const { stdout, stderr } = captureStreams(
      () => {
        streamConsole.log("pending")
        drainProcessStreams((failure) => {
          MutableRef.set(drained, true)
          assertNone(failure)
        })
        expect(MutableRef.get(drained)).toBe(false)
        O.getOrThrow(MutableRef.get(callback))()
        expect(MutableRef.get(drained)).toBe(true)
      },
      {
        stdoutWrite: (_chunk, onWritten) => {
          MutableRef.set(callback, O.some(onWritten))
          return false
        }
      }
    )
    expect(stdout).toEqual(["pending\n"])
    expect(stderr).toEqual([])
  })

  it("routes log-like calls to stdout and error-like calls to stderr as single lines", () => {
    const { stdout, stderr } = captureStreams(() => {
      streamConsole.log("hello", 1, { a: [1, 2] })
      streamConsole.info("info")
      streamConsole.debug("debug")
      streamConsole.dir({ b: 2 })
      streamConsole.dirxml("dirxml")
      streamConsole.group("group")
      streamConsole.groupCollapsed("collapsed")
      streamConsole.table([{ c: 3 }])
      streamConsole.timeLog("timer", "detail")
      streamConsole.error("boom", new Error("cause").message)
      streamConsole.warn("careful")
      streamConsole.trace("where")
      streamConsole.assert(true, "silent")
      streamConsole.assert(false, "loud")
    })
    expect(stdout).toEqual([
      'hello 1 {\n  "a": [\n    1,\n    2\n  ]\n}\n',
      "info\n",
      "debug\n",
      '{\n  "b": 2\n}\n',
      "dirxml\n",
      "group\n",
      "collapsed\n",
      '[\n  {\n    "c": 3\n  }\n]\n',
      "timer detail\n"
    ])
    expect(stderr).toEqual(["boom cause\n", "careful\n", "where\n", "Assertion failed: loud\n"])
  })

  it("keeps multi-byte characters intact across the 8 KiB chunk boundary", () => {
    const twoChunksOfTwoByteChars = Str.repeat(6_000)("\u00e9")
    const { stdout, stderr } = captureStreams(() => {
      streamConsole.log(twoChunksOfTwoByteChars)
      streamConsole.error(twoChunksOfTwoByteChars)
    })
    expect(A.length(stdout)).toBeGreaterThan(1)
    expect(A.join(stdout, "")).toBe(`${twoChunksOfTwoByteChars}\n`)
    expect(A.join(stderr, "")).toBe(`${twoChunksOfTwoByteChars}\n`)
    expect(Str.includes("\uFFFD")(A.join(stdout, ""))).toBe(false)
  })

  it("treats grouping, counting, and timing bookkeeping as silent", () => {
    const { stdout, stderr } = captureStreams(() => {
      streamConsole.clear()
      streamConsole.count("c")
      streamConsole.countReset("c")
      streamConsole.groupEnd()
      streamConsole.time("t")
      streamConsole.timeEnd("t")
    })
    expect(A.isReadonlyArrayEmpty(stdout)).toBe(true)
    expect(A.isReadonlyArrayEmpty(stderr)).toBe(true)
  })

  it.effect("serves Effect Console.log once provided to a program", () =>
    Effect.gen(function* () {
      const stdout: Array<string> = []
      const originalOut = process.stdout.write
      yield* Effect.acquireUseRelease(
        Effect.sync(() => {
          process.stdout.write = (
            chunk: string | Uint8Array,
            encoding?: string | WriteCallback,
            callback?: WriteCallback
          ) => {
            stdout.push(P.isString(chunk) ? chunk : new TextDecoder().decode(chunk))
            if (P.isFunction(encoding)) encoding()
            callback?.()
            return true
          }
        }),
        () => Console.log("through effect").pipe(Effect.provideService(Console.Console, streamConsole)),
        () =>
          Effect.sync(() => {
            process.stdout.write = originalOut
          })
      )
      expect(stdout).toEqual(["through effect\n"])
    })
  )

  it("waits for the tracked writes to complete before continuing", () => {
    const callbacks: Array<() => void> = []
    const originalOut = process.stdout.write
    process.stdout.write = ((_chunk: string | Uint8Array, callback?: WriteCallback) => {
      if (callback !== undefined) {
        callbacks.push(callback)
      }
      return true
    }) as WriteFn
    try {
      streamConsole.log("queued")
      let drained = false
      drainProcessStreams(() => {
        drained = true
      })
      expect(drained).toBe(false)
      for (const callback of callbacks) {
        callback()
      }
      expect(drained).toBe(true)
      let immediate = false
      drainProcessStreams(() => {
        immediate = true
      })
      expect(immediate, "with nothing in flight the continuation runs synchronously").toBe(true)
    } finally {
      process.stdout.write = originalOut
    }
  })

  it("holds the drain until the last of several in-flight writes completes", () => {
    const callbacks: Array<() => void> = []
    const originalOut = process.stdout.write
    const originalErr = process.stderr.write
    const queueWrite = ((_chunk: string | Uint8Array, callback?: WriteCallback) => {
      if (callback !== undefined) {
        callbacks.push(callback)
      }
      return true
    }) as WriteFn
    process.stdout.write = queueWrite
    process.stderr.write = queueWrite
    try {
      streamConsole.log("first")
      streamConsole.error("second")
      streamConsole.log("third")
      expect(callbacks).toHaveLength(2)
      let drained = false
      drainProcessStreams(() => {
        drained = true
      })
      callbacks[1]?.()
      expect(drained, "stderr finishes independently while stdout is pending").toBe(false)
      callbacks[0]?.()
      expect(drained, "stdout preserves its FIFO order: the queued third line is still pending").toBe(false)
      expect(callbacks).toHaveLength(3)
      callbacks[2]?.()
      expect(drained).toBe(true)
    } finally {
      process.stdout.write = originalOut
      process.stderr.write = originalErr
    }
  })

  it("serializes a 100 KiB UTF-8 line and later logs through bounded callback-driven chunks", () => {
    const chunks: Array<Uint8Array> = []
    const callbacks: Array<() => void> = []
    const encoder = new TextEncoder()
    const line = Str.repeat(20 * 1024)("€ab")
    expect(encoder.encode(line).byteLength).toBe(100 * 1024)
    const expected = encoder.encode(`${line}\nFOOTER\n`)
    const originalOut = process.stdout.write
    process.stdout.write = ((chunk: string | Uint8Array, callback?: WriteCallback) => {
      chunks.push(P.isString(chunk) ? encoder.encode(chunk) : chunk)
      if (callback !== undefined) {
        callbacks.push(callback)
      }
      return false
    }) as WriteFn
    try {
      streamConsole.log(line)
      streamConsole.log("FOOTER")
      expect(chunks).toHaveLength(1)
      let drained = false
      drainProcessStreams(() => {
        drained = true
      })
      let offset = 0
      for (const [index, callback] of callbacks.entries()) {
        expect(drained).toBe(false)
        const chunk = chunks[index]
        expect(chunk).toBeDefined()
        if (chunk !== undefined) {
          expect(chunk.byteLength).toBeLessThanOrEqual(8192)
          expect(chunk).toEqual(expected.subarray(offset, offset + chunk.byteLength))
          offset += chunk.byteLength
        }
        expect(chunks).toHaveLength(index + 1)
        callback()
      }
      expect(offset).toBe(expected.byteLength)
      expect(drained).toBe(true)
    } finally {
      process.stdout.write = originalOut
    }
  })

  const withSynchronousStdout = <A>(
    run: () => A
  ): { readonly result: A; readonly bytes: number; readonly maxDepth: number } => {
    const originalOut = process.stdout.write
    let bytes = 0
    let depth = 0
    let maxDepth = 0
    process.stdout.write = ((chunk: string | Uint8Array, callback?: WriteCallback) => {
      depth += 1
      maxDepth = Math.max(maxDepth, depth)
      try {
        bytes += P.isString(chunk) ? new TextEncoder().encode(chunk).byteLength : chunk.byteLength
        callback?.()
        return true
      } finally {
        depth -= 1
      }
    }) as WriteFn
    try {
      const result = run()
      return { result, bytes, maxDepth }
    } finally {
      process.stdout.write = originalOut
    }
  }

  it("writes a multi-megabyte line byte-exact without nesting synchronously settled chunks", () => {
    const line = Str.repeat(2 * 1024 * 1024)("x")
    const captured = withSynchronousStdout(() => {
      streamConsole.log(line)
      let drained = false
      drainProcessStreams((failure) => {
        drained = true
        assertNone(failure)
      })
      return drained
    })
    expect(captured.result).toBe(true)
    expect(captured.bytes).toBe(2 * 1024 * 1024 + 1)
    expect(
      captured.maxDepth,
      "a synchronously settled chunk never nests the next write, which would overflow the stack"
    ).toBe(1)
  })

  it("starts queued lines without nesting when a blocked stream then settles synchronously", () => {
    const originalOut = process.stdout.write
    const pending: Array<WriteCallback> = []
    process.stdout.write = ((_chunk: string | Uint8Array, callback?: WriteCallback) => {
      if (callback !== undefined) {
        pending.push(callback)
      }
      return false
    }) as WriteFn
    try {
      A.forEach(A.range(1, 2000), (index) => streamConsole.log(`line ${index}`))
    } finally {
      process.stdout.write = originalOut
    }
    expect(pending).toHaveLength(1)
    const captured = withSynchronousStdout(() => {
      A.forEach(pending, (callback) => callback())
      let drained = false
      drainProcessStreams(() => {
        drained = true
      })
      return drained
    })
    expect(captured.result).toBe(true)
    expect(captured.bytes).toBe(A.reduce(A.range(2, 2000), 0, (total, index) => total + Str.length(`line ${index}\n`)))
    expect(captured.maxDepth).toBe(1)
  })

  it.layer(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer))((it) =>
    it.effect(
      "delivers a large block through a pipe before a forced exit under Bun",
      Effect.fnUntraced(function* () {
        const modulePath = NodeURL.fileURLToPath(new URL("../src/cli/Stdout.ts", import.meta.url))
        const script = A.join(
          [
            "const { streamConsole, drainProcessStreams } = await import(process.argv[1]);",
            'streamConsole.log("x".repeat(4 * 1024 * 1024) + "FOOTER");',
            "drainProcessStreams(() => process.exit(0));"
          ],
          "\n"
        )
        const child = yield* StepExec.runCaptured({
          command: "bun",
          args: ["--eval", script, modulePath],
          cwd: NodeURL.fileURLToPath(new URL("..", import.meta.url)),
          source: "stdout",
          bound: StepExec.OutputBound.make({ maxChars: 5 * 1024 * 1024, truncatedNotice: "\n[test] truncated" }),
          timeout: "60 seconds",
          extendEnv: true
        })
        expect(child.exitCode).toBe(0)
        expect(child.truncated).toBe(false)
        expect(Str.length(child.output)).toBe(4 * 1024 * 1024 + Str.length("FOOTER\n"))
        expect(Str.endsWith("FOOTER\n")(child.output)).toBe(true)
      }),
      { timeout: 90_000 }
    )
  )
})

const runReport = Effect.fnUntraced(function* (
  failure: Error,
  stderrWrite?: (chunk: string | Uint8Array, callback: WriteCallback) => boolean
) {
  const stdout: Array<string> = []
  const stderr: Array<string> = []
  const originalOut = process.stdout.write
  const originalErr = process.stderr.write
  const capture =
    (into: Array<string>, write?: (chunk: string | Uint8Array, callback: WriteCallback) => boolean) =>
    (chunk: string | Uint8Array, encoding?: string | WriteCallback, callback?: WriteCallback): boolean => {
      into.push(P.isString(chunk) ? chunk : new TextDecoder().decode(chunk))
      const done = P.isFunction(encoding) ? encoding : callback
      if (write !== undefined && done !== undefined) return write(chunk, done)
      done?.()
      return true
    }
  const exit = yield* Effect.acquireUseRelease(
    Effect.sync(() => {
      process.stdout.write = capture(stdout) as WriteFn
      process.stderr.write = capture(stderr, stderrWrite) as WriteFn
    }),
    () =>
      CliRuntime.main(Effect.fail(failure), {
        platform: Layer.empty,
        usageExitCode: 1,
        render: renderCliFailure([])
      }).pipe(Effect.provideService(Console.Console, streamConsole), Effect.exit),
    () =>
      Effect.sync(() => {
        process.stdout.write = originalOut
        process.stderr.write = originalErr
      })
  )
  const code = Exit.match(exit, {
    onSuccess: () => 0,
    onFailure: (cause) => cause.pipe(Cause.squash, Runtime.getErrorExitCode)
  })
  return { code, stdout, stderr }
})

describe("CliRuntime.main through the stream console", () => {
  beforeEach(resetProcessStreamStateForTesting)

  it.effect("writes the kit's failure report on stderr and exits 1", () =>
    Effect.gen(function* () {
      const { code, stdout, stderr } = yield* runReport(new Error("boom"))
      expect(stdout).toEqual([])
      expect(stderr).toEqual(["boom\n"])
      expect(code).toBe(1)
    })
  )

  it.effect("keeps a CliReportedExit silent and keeps its exit code", () =>
    Effect.gen(function* () {
      const { code, stdout, stderr } = yield* runReport(CliReportedExit.make({ message: "printed", exitCode: 3 }))
      expect(stdout).toEqual([])
      expect(stderr).toEqual([])
      expect(code).toBe(3)
    })
  )

  it.effect("latches a failed stderr write of the report and reports it on stdout", () =>
    Effect.gen(function* () {
      const { code, stdout, stderr } = yield* runReport(new Error("boom"), (_chunk, callback) => {
        callback(new Error("EPIPE"))
        return false
      })
      const failure = MutableRef.make<O.Option<StreamWriteFailure>>(O.none())
      drainProcessStreams((value) => MutableRef.set(failure, value))
      expect(stderr).toEqual(["boom\n"])
      expect(stdout).toEqual(["[beep-cli] stderr write failed: EPIPE; later stderr lines are dropped\n"])
      assertSome(
        MutableRef.get(failure),
        StreamWriteFailure.make({ stream: "stderr", message: "EPIPE", droppedLines: 1 })
      )
      expect(code).toBe(1)
    })
  )
})
