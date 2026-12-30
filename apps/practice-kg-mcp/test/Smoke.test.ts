import * as BunFileSystem from "@effect/platform-bun/BunFileSystem"
import * as BunPath from "@effect/platform-bun/BunPath"
import { expect } from "@effect/vitest"
import * as A from "effect/Array"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import { flow } from "effect/Function"
import * as Layer from "effect/Layer"
import * as Path from "effect/Path"
import * as R from "effect/Record"
import * as Result from "effect/Result"
import * as S from "effect/Schema"

import { PracticeKgToolkit } from "@beep/law-practice-server"
import { it } from "@beep/test-runner"

import { SmokeFailure } from "../src/PracticeKgMcp.errors.ts"
import { SmokeProcess, checkCompiledHost } from "../src/smoke.ts"

const json = flow(S.encodeUnknownResult(S.fromJsonString(S.Unknown)), Result.getOrThrow)
const serverInfo = { name: "beep-practice-kg" }
const discover = json({
  result: { _meta: { "io.modelcontextprotocol/serverInfo": serverInfo }, supportedVersions: ["2026-07-28"] }
})
const tools = A.map(R.keys(PracticeKgToolkit.tools), (name) => ({ name }))
const list = json({ id: 1, result: { tools } })
const denied = {
  bundle_version: "fixture",
  data: { columns: [], rows: [] },
  epistemic_status: "derived-from-official-records",
  tier: "complete",
  total: 0,
  truncated: false
}
const searchResponse = (text: unknown, structuredContent: unknown, isError = false) =>
  json({
    jsonrpc: "2.0",
    id: 3,
    result: {
      _meta: { "io.modelcontextprotocol/serverInfo": serverInfo },
      resultType: "complete",
      content: text === undefined ? [] : [{ type: "text", text: json(text) }],
      structuredContent,
      isError
    }
  })
const call = searchResponse(denied, denied)
const initialize = json({ id: 0, result: { protocolVersion: "2025-11-25", serverInfo } })
const schemaVersion = { duckdb: "5", pglite: "5" }
const report = {
  ok: true,
  extensionVersion: "1",
  bundleVersion: "fixture",
  schemaVersion,
  nodes: 4,
  matters: 1,
  tools: A.length(tools)
}
const manifest = json({
  server: {
    mcp_config: {
      command: "host",
      env: {
        BUNDLE_DIR: "${user_config.bundle_dir}",
        NODE_PATH: "${__dirname}/modules",
        PRACTICE_KG_CORPUS_ROOT: "${user_config.corpus_root}"
      }
    }
  }
})
const bundleManifest = json({
  builtAt: "2026-08-13T00:00:00.000Z",
  bundleVersion: "fixture",
  corpusRootExpected: true,
  corpusSnapshotAt: "2026-08-12T00:00:00.000Z",
  counts: { documents: 1, edges: 3, emails: 0, nodes: 4 },
  schemaVersion,
  sourceRuns: { base: "included", includedRuns: [], refresh202607: "excluded" }
})

const replay = Effect.fnUntraced(function* ({
  staged = manifest,
  responses = A.join([discover, list, call], "\n"),
  exit = 0,
  handshake = A.join([initialize, list], "\n"),
  selfCheck = json(report)
} = {}) {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const root = yield* fs.makeTempDirectoryScoped()
  const stage = path.join(root, "stage")
  const bundle = path.join(root, "bundle")
  const executable = path.join(stage, "host")
  yield* fs.makeDirectory(stage)
  yield* fs.makeDirectory(bundle)
  yield* fs.writeFileString(path.join(stage, "manifest.json"), staged)
  yield* fs.writeFileString(path.join(bundle, "bundle.manifest.json"), bundleManifest)
  const child = (stdout: string, code: number) => ({
    stdout: new Response(stdout).body,
    exited: Promise.resolve(code)
  })
  const children = [child(responses, exit), child(handshake, 0), child(selfCheck, 0)]
  const calls: Array<ReadonlyArray<unknown>> = []
  const result = yield* checkCompiledHost(executable, bundle, root).pipe(
    Effect.provideService(SmokeProcess, {
      spawn: (argv, options) => {
        const next = A.getUnsafe(children, A.length(calls))
        calls.push([argv, options])
        return next
      },
      env: {
        PRACTICE_KG_BUNDLE_DIR: "wrong",
        PRACTICE_KG_CORPUS_ROOT: "wrong",
        NODE_PATH: "wrong",
        BEEP_LAW_PRACTICE_PRINCIPAL: "7",
        BEEP_LAW_PRACTICE_MATTER_AUTHORITY: "wrong",
        BUNDLE_DIR: "wrong"
      }
    }),
    Effect.result
  )
  return { calls, result, root, stage, bundle, executable }
})

it.layer(Layer.merge(BunFileSystem.layer, BunPath.layer))("compiled smoke", (it) => {
  it.effect(
    "replays discovery, classic initialization and self-check with only the staged bundle",
    Effect.fnUntraced(function* () {
      const { calls, result, root, stage, bundle, executable } = yield* replay({ exit: 130 })
      expect(result).toMatchObject({ _tag: "Success" })
      expect(calls).toHaveLength(3)
      const options = { cwd: root, env: { BUNDLE_DIR: bundle }, stderr: "inherit", stdout: "pipe" }
      expect(calls[0]).toEqual([
        [
          "sh",
          "-c",
          expect.stringMatching(/server\/discover.*tools\/list.*corpus_search_text/),
          "practice-kg-smoke",
          executable
        ],
        { ...options, env: { BUNDLE_DIR: bundle, NODE_PATH: `${stage}/modules` } }
      ])
      expect(calls[1]).toEqual([
        [
          "sh",
          "-c",
          expect.stringMatching(/initialize.*notifications\/initialized.*tools\/list/),
          "practice-kg-handshake",
          executable
        ],
        options
      ])
      expect(calls[2]).toEqual([[executable, "--self-check"], { ...options, stdin: "ignore" }])
    })
  )
  const exposed = { ...denied, data: { columns: ["snippet"], rows: [["smoke fixture"]] } }
  const stale = { ...denied, bundle_version: "other" }
  const invalidSearches: ReadonlyArray<readonly [string, string]> = [
    ["missing text", searchResponse(undefined, denied)],
    ["rows in text", searchResponse(exposed, denied)],
    ["rows in structured content", searchResponse(denied, exposed)],
    ["a nonzero total", searchResponse(denied, { ...denied, total: 1 })],
    ["unexpected metadata", searchResponse({ ...denied, note: "smoke fixture" }, denied)],
    ["a tool error", searchResponse(denied, denied, true)],
    ["a mismatched version", searchResponse(stale, denied)],
    ["a stale bundle", searchResponse(stale, stale)]
  ]
  for (const [reason, response] of invalidSearches) {
    it.effect(
      `rejects anonymous search with ${reason}`,
      Effect.fnUntraced(function* () {
        const { result } = yield* replay({ responses: A.join([discover, list, response], "\n") })
        expect(result).toMatchObject({ _tag: "Failure", failure: expect.any(SmokeFailure) })
      })
    )
  }
  const failures = [
    { input: { staged: "{}" }, message: "mcp_config contract", count: 0 },
    { input: { exit: 17 }, message: "exited with code 17", count: 1 },
    { input: { responses: "" }, message: "no server/discover response", count: 1 },
    { input: { responses: "{}\n{}" }, message: "server/discover response was invalid", count: 1 },
    {
      input: {
        responses: A.join(
          [
            json({
              result: {
                _meta: { "io.modelcontextprotocol/serverInfo": serverInfo },
                supportedVersions: ["2025-11-25"]
              }
            }),
            list
          ],
          "\n"
        )
      },
      message: "does not advertise 2026-07-28",
      count: 1
    },
    {
      input: {
        responses: A.join([discover, json({ result: { tools: A.map(tools, () => ({ name: "kg_clients" })) } })], "\n")
      },
      message: "expected toolkit tools: kg_clients",
      count: 1
    },
    { input: { responses: `${discover}\n{}` }, message: "Tools/list response was invalid", count: 1 },
    {
      input: { responses: `${discover}\n${json({ result: { tools: [] } })}` },
      message: "did not list the expected toolkit",
      count: 1
    },
    {
      input: { responses: `${discover}\n${list}\n{}` },
      message: "corpus_search_text response was invalid",
      count: 1
    },
    { input: { handshake: list }, message: "did not negotiate initialize", count: 2 },
    { input: { handshake: initialize }, message: "no tool list after", count: 2 },
    {
      input: { handshake: `${initialize}\n${json({ id: 1, result: { tools: [] } })}` },
      message: "listed 0 tools",
      count: 2
    },
    {
      input: { selfCheck: A.join([json(report), json(report)], "\n") },
      message: "self-check line was invalid: {",
      count: 3
    },
    { input: { selfCheck: "{}" }, message: "self-check line was invalid", count: 3 },
    {
      input: { selfCheck: json({ ...report, bundleVersion: "stale" }) },
      message: "another bundle or toolkit",
      count: 3
    }
  ]
  for (const { input, message, count } of failures) {
    it.effect(
      `stops on ${message}`,
      Effect.fnUntraced(function* () {
        const { calls, result } = yield* replay(input)
        expect(calls).toHaveLength(count)
        expect(result).toMatchObject({ _tag: "Failure", failure: expect.any(SmokeFailure) })
        expect(result).toMatchObject({ failure: { message: expect.stringContaining(message) } })
      })
    )
  }
})
