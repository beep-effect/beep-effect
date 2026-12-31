import { NodeServices } from "@effect/platform-node"
import { expect } from "@effect/vitest"
import * as Effect from "effect/Effect"
import { flow } from "effect/Function"
import * as Result from "effect/Result"
import * as S from "effect/Schema"

import { collectSchemaTopologyViolations } from "@beep/repo-cli/test/Lint"
import { it } from "@beep/test-runner"
import { A } from "@beep/utils"

import { withTempWorkingDirectory, writeProjectFile } from "./support/CommandTest.ts"

const encodeJson = flow(S.encodeUnknownResult(S.fromJsonString(S.Unknown)), Result.getOrThrow)

it.layer(NodeServices.layer, { timeout: "5 seconds" })("schema topology lint", (it) => {
  it.effect(
    "accepts concept entry points and similarly named aliases",
    Effect.fn("SchemaTopologyTest.keepsCanonicalTopology")(function* () {
      yield* withTempWorkingDirectory(
        Effect.gen(function* () {
          yield* writeProjectFile(
            "packages/foundation/modeling/schema/src/Glob/index.ts",
            'export * from "./Glob.ts";\n'
          )
          yield* writeProjectFile(
            "packages/foundation/modeling/schema/package.json",
            encodeJson({ exports: { "./Glob": "./src/Glob/index.ts" } })
          )
          yield* writeProjectFile(
            "tsconfig.json",
            encodeJson({
              compilerOptions: {
                paths: {
                  "@beep/schema/Glob": ["packages/foundation/modeling/schema/src/Glob/index.ts"],
                  "@beep/schema/HttpStatus": ["packages/foundation/modeling/schema/src/HttpStatus/index.ts"]
                }
              }
            })
          )
          const violations = yield* collectSchemaTopologyViolations()
          expect(violations).toEqual([])
        })
      )
    })
  )

  it.effect(
    "reports one diagnostic per retired alias or target even when both match",
    Effect.fn("SchemaTopologyTest.aliases")(function* () {
      yield* withTempWorkingDirectory(
        Effect.gen(function* () {
          yield* writeProjectFile(
            "tsconfig.json",
            encodeJson({
              compilerOptions: {
                paths: {
                  "@beep/schema/Http/*": ["./other/*"],
                  "@beep/schema/color": ["packages/foundation/modeling/schema/src/color/index.ts"],
                  "@beep/schema/internal/yaml": ["./other.ts"],
                  alternate: [
                    "packages/foundation/modeling/schema/src/internal/markdown.ts",
                    "packages/foundation/modeling/schema/src/Glob.ts",
                    "packages/foundation/modeling/schema/src/Dom/index.ts",
                    "packages/foundation/modeling/schema/src/csv/index.ts"
                  ]
                }
              }
            })
          )
          const violations = yield* collectSchemaTopologyViolations()
          expect(A.map(violations, ({ file, detail }) => [file, detail])).toEqual([
            ["tsconfig.json", 'root tsconfig contains retired lowercase schema topology segment "color"'],
            ["tsconfig.json", 'root tsconfig contains retired lowercase schema topology segment "csv"'],
            [
              "tsconfig.json",
              'root tsconfig contains retired public parser seam alias "@beep/schema/internal/markdown"'
            ],
            ["tsconfig.json", 'root tsconfig contains retired public parser seam alias "@beep/schema/internal/yaml"'],
            ["tsconfig.json", 'root tsconfig contains retired schema suite aggregator alias "Dom"'],
            ["tsconfig.json", 'root tsconfig contains retired schema suite aggregator alias "Http"'],
            ["tsconfig.json", "root tsconfig points at promoted schema root shim Glob.ts"]
          ])
        })
      )
    })
  )

  it.effect(
    "reports retired exports, aliases, directories, shims, and cross-concept barrels",
    Effect.fn("SchemaTopologyTest.reportsRetiredTopology")(function* () {
      yield* withTempWorkingDirectory(
        Effect.gen(function* () {
          yield* writeProjectFile(
            "tsconfig.json",
            encodeJson({
              compilerOptions: {
                paths: {
                  "@beep/schema/color": ["packages/foundation/modeling/schema/src/color/index.ts"],
                  "@beep/schema/Http": ["packages/foundation/modeling/schema/src/Http/index.ts"],
                  "@beep/schema/internal/markdown": ["packages/foundation/modeling/schema/src/internal/markdown.ts"]
                }
              }
            })
          )
          yield* writeProjectFile(
            "packages/foundation/modeling/schema/package.json",
            encodeJson({
              exports: {
                "./color": "./src/color/index.ts",
                "./ExpectCT": "./src/ExpectCT/index.ts",
                "./Http": "./src/Http/index.ts",
                "./internal/markdown": "./src/internal/markdown.ts",
                "./private-role": "./src/Example/Example.schema.ts"
              },
              publishConfig: {
                exports: { "./person/*": "./dist/person/*.js" }
              }
            })
          )
          yield* writeProjectFile("packages/foundation/modeling/schema/src/color/index.ts", "export {};\n")
          yield* writeProjectFile("packages/foundation/modeling/schema/src/Glob.ts", "export {};\n")
          yield* writeProjectFile(
            "packages/foundation/modeling/schema/src/Example/index.ts",
            'export * from "../Sibling/index.ts";\n'
          )

          const violations = yield* collectSchemaTopologyViolations()
          const details = A.map(violations, (violation) => violation.detail)

          expect(details).toEqual(
            expect.arrayContaining([
              expect.stringContaining("retired lowercase schema subpath"),
              expect.stringContaining("retired compatibility casing subpath"),
              expect.stringContaining("retired schema suite aggregator"),
              expect.stringContaining("retired public schema parser seam"),
              expect.stringContaining("private role file"),
              expect.stringContaining("retired lowercase schema source directory"),
              expect.stringContaining("root shim file"),
              expect.stringContaining("sibling concept modules"),
              expect.stringContaining("root tsconfig contains retired lowercase")
            ])
          )
        })
      )
    })
  )
})
