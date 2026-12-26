/**
 * Effect governance command suite.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { $RepoCliId } from "@beep/identity/packages";
import { failWithPrintedExit, failWithReportedExit } from "@beep/repo-cli-kit/cli/ExitCodeError";
import { printCommandJson } from "@beep/repo-cli-kit/cli/Json";
import { printLines } from "@beep/repo-cli-kit/cli/Printer";
import { BoolKeyDefaultFalse } from "@beep/schema/SchemaUtils/withKeyDefaults";
import { Text } from "@beep/utils";
import * as A from "effect/Array";
import * as Console from "effect/Console";
import * as Command from "effect/cli/Command";
import * as Flag from "effect/cli/Flag";
import * as Effect from "effect/Effect";
import * as P from "effect/Predicate";
import * as R from "effect/Record";
import * as S from "effect/Schema";
import { AllowlistCheckOptions, reportAllowlistCheckSummary, runAllowlistCheck } from "./AllowlistCheck.ts";
import { EffectFnRulesOptions, runEffectFnRules } from "./EffectFn.ts";
import { EffectImportCorpusMode, EffectImportRulesOptions, runEffectImportRules } from "./EffectImports.ts";
import { MarkdownFencesOptions } from "./MarkdownFences.model.ts";
import { formatMarkdownFenceFailure, MarkdownFenceTypechecker, runMarkdownFences } from "./MarkdownFences.ts";
import {
  isRepoRelativeDirectoryPrefix,
  NoNativeRuntimeRulesOptions,
  runNoNativeRuntimeRules,
} from "./NoNativeRuntime.ts";
import { NoTrackedPythonOptions } from "./NoTrackedPython.model.ts";
import { formatNoTrackedPythonFinding, runNoTrackedPython } from "./NoTrackedPython.ts";
import { PrivateHomePathsOptions } from "./PrivateHomePaths.model.ts";
import { formatPrivateHomePathFinding, runPrivateHomePaths } from "./PrivateHomePaths.ts";
import { runTerseEffectRules, TerseEffectRulesOptions } from "./TerseEffect.ts";
import { TrackedShellAllowlistOptions } from "./TrackedShellAllowlist.model.ts";
import { formatTrackedShellFinding, runTrackedShellAllowlist } from "./TrackedShellAllowlist.ts";
import type { EffectFnRulesSummary } from "./EffectFn.ts";

const $I = $RepoCliId.create("commands/Laws/Laws.command");

const lawSelectionFields = {
  check: BoolKeyDefaultFalse,
  exclude: S.String.pipe(S.withConstructorDefault(Effect.succeed("")), S.withDecodingDefaultKey(Effect.succeed(""))),
  include: S.String.pipe(S.withConstructorDefault(Effect.succeed("*")), S.withDecodingDefaultKey(Effect.succeed("*"))),
};

class EffectImportsCommandOptions extends S.Opaque<EffectImportsCommandOptions, { readonly brand: unique symbol }>()(
  S.Struct({
    ...lawSelectionFields,
    write: BoolKeyDefaultFalse,
    candidate: BoolKeyDefaultFalse,
    mode: EffectImportCorpusMode.pipe(
      S.withConstructorDefault(Effect.succeed("code" as const)),
      S.withDecodingDefaultKey(Effect.succeed("code" as const))
    ),
    enforceDocumentation: BoolKeyDefaultFalse,
    json: BoolKeyDefaultFalse,
    includePrefix: S.String.pipe(
      S.withConstructorDefault(Effect.succeed("")),
      S.withDecodingDefaultKey(Effect.succeed(""))
    ),
  }).pipe(
    $I.annoteSchema("EffectImportsCommandOptions", {
      description: "CLI options for effect import governance command.",
    })
  )
) {}

class TerseEffectCommandOptions extends S.Opaque<TerseEffectCommandOptions, { readonly brand: unique symbol }>()(
  S.Struct({
    ...lawSelectionFields,
    write: BoolKeyDefaultFalse,
    advisory: BoolKeyDefaultFalse,
  }).pipe(
    $I.annoteSchema("TerseEffectCommandOptions", {
      description: "CLI options for terse Effect style command.",
    })
  )
) {}

class EffectFnCommandOptions extends S.Opaque<EffectFnCommandOptions, { readonly brand: unique symbol }>()(
  S.Struct({
    ...lawSelectionFields,
  }).pipe(
    $I.annoteSchema("EffectFnCommandOptions", {
      description: "CLI options for the Effect.fn supplemental law.",
    })
  )
) {}

class NoNativeRuntimeCommandOptions extends S.Opaque<
  NoNativeRuntimeCommandOptions,
  { readonly brand: unique symbol }
>()(
  S.Struct({
    ...lawSelectionFields,
    includePrefix: S.String.pipe(
      S.withConstructorDefault(Effect.succeed("")),
      S.withDecodingDefaultKey(Effect.succeed(""))
    ),
  }).pipe(
    $I.annoteSchema("NoNativeRuntimeCommandOptions", {
      description: "CLI options for native runtime parity checks.",
    })
  )
) {}

const parseExcludePaths = (excludeValue: string): ReadonlyArray<string> =>
  Text.splitCommaSeparatedTrimmed(excludeValue);

const parseIncludePaths = (includeValue: string): ReadonlyArray<string> | undefined =>
  includeValue === "*" ? undefined : Text.splitCommaSeparatedTrimmed(includeValue);

const includePathsOption = (includeValue: string): { readonly includePaths?: ReadonlyArray<string> } => {
  const includePaths = parseIncludePaths(includeValue);
  return includePaths === undefined ? {} : { includePaths };
};

const includeFlag = Flag.String("include").pipe(
  Flag.withDescription("Comma-separated repo-relative source files to scan; defaults to the full source scope"),
  Flag.withDefault("*")
);

const excludeFlag = Flag.String("exclude").pipe(
  Flag.withDescription("Comma-separated list of file paths to exclude"),
  Flag.withDefault("")
);

const reportDiagnosticLaw = Effect.fn("Laws.reportDiagnosticLaw")(function* (
  name: string,
  check: boolean,
  summary: Pick<
    EffectFnRulesSummary,
    "scannedFiles" | "touchedFiles" | "violationCount" | "diagnostics" | "strictFailure"
  >
) {
  const prefix = `effect-governance-${name}`;
  yield* printLines([
    `[${prefix}] mode=${check ? "check" : "report"}`,
    `[${prefix}] scanned_files=${summary.scannedFiles}`,
    `[${prefix}] touched_files=${summary.touchedFiles}`,
    `[${prefix}] violations=${summary.violationCount}`,
    ...A.map(
      summary.diagnostics,
      (diagnostic) =>
        `- ${diagnostic.file}:${diagnostic.line}:${diagnostic.column} [${diagnostic.ruleId}] ${diagnostic.message}`
    ),
  ]);
  if (summary.strictFailure) {
    return yield* failWithReportedExit(`${prefix}: check failed.`);
  }
});

const includePrefixFlag = Flag.String("include-prefix").pipe(
  Flag.withDescription("Comma-separated repo-relative directory prefixes to scan"),
  Flag.withDefault("")
);

const logTerseEffectFileGroup = Effect.fn("Laws.logTerseEffectFileGroup")(function* (
  label: string,
  files: ReadonlyArray<string>,
  findings: ReadonlyArray<string>
) {
  yield* Console.log(`[effect-governance-terse-effect] ${label}_files=${files.length}`);
  for (const filePath of files) {
    yield* Console.log(`[effect-governance-terse-effect] ${label}: ${filePath}`);
  }
  for (const finding of findings) {
    yield* Console.log(`[effect-governance-terse-effect] ${label}_finding: ${finding}`);
  }
});

const lawsEffectImportsCommand = Command.make(
  "effect-imports",
  {
    write: Flag.Boolean("write").pipe(Flag.withDefault(false), Flag.withDescription("Persist import rewrites to disk")),
    check: Flag.Boolean("check").pipe(
      Flag.withDefault(false),
      Flag.withDescription("Fail when any rewrite is required")
    ),
    candidate: Flag.Boolean("candidate").pipe(
      Flag.withDefault(false),
      Flag.withDescription("Dry-run an explicit include scope before promoting it; cannot be combined with --write")
    ),
    mode: Flag.Literals("mode", EffectImportCorpusMode.literals).pipe(
      Flag.withDefault("code"),
      Flag.withDescription("Corpus representation to scan: executable code, JSDoc fences, or Markdown fences")
    ),
    enforceDocumentation: Flag.Boolean("enforce-documentation").pipe(
      Flag.withDefault(true),
      Flag.withDescription("Make JSDoc or Markdown root Effect imports blocking")
    ),
    json: Flag.Boolean("json").pipe(
      Flag.withDefault(false),
      Flag.withDescription("Emit the complete migration summary as schema-shaped JSON")
    ),
    exclude: excludeFlag,
    include: includeFlag,
    includePrefix: includePrefixFlag,
  },
  // fallow-ignore-next-line complexity -- CLI adapter keeps flag validation, JSON and text rendering, and exit semantics in one command transaction covered by fixtures. Owner: @beep/repo-cli. Exit: split once laws output rendering moves to a shared report renderer.
  Effect.fn(function* ({ write, check, candidate, mode, enforceDocumentation, json, exclude, include, includePrefix }) {
    const options = EffectImportsCommandOptions.make({
      write,
      check,
      candidate,
      mode,
      enforceDocumentation,
      json,
      exclude,
      include,
      includePrefix,
    });
    if (options.candidate && options.write) {
      return yield* failWithPrintedExit("effect-governance-imports: --candidate is dry-run only.");
    }
    if (options.candidate && options.include === "*" && options.includePrefix === "") {
      return yield* failWithPrintedExit(
        "effect-governance-imports: --candidate requires an explicit --include or --include-prefix scope."
      );
    }
    const summary = yield* runEffectImportRules(
      EffectImportRulesOptions.make({
        write: options.write,
        strictCheck: options.check,
        candidate: options.candidate,
        effectOnly: true,
        mode: options.mode,
        enforceDocumentation: options.enforceDocumentation,
        excludePaths: parseExcludePaths(options.exclude),
        includePrefixes: parseExcludePaths(options.includePrefix),
        promotedFamilyPrefixes: ["apps", "packages", "scripts", "goals", "explorations", "tools", ".claude", ".github"],
        ...includePathsOption(options.include),
      })
    );

    const operation = options.write ? "write" : "dry-run";
    if (options.json) {
      yield* printCommandJson(summary);
      if (summary.strictFailure) {
        return yield* failWithReportedExit("effect-governance-imports: check failed.");
      }
      return;
    }

    yield* Console.log(`[effect-governance-imports] operation=${operation}`);
    yield* Console.log(`[effect-governance-imports] corpus=${options.mode}`);
    yield* Console.log(`[effect-governance-imports] candidate=${options.candidate}`);
    yield* Console.log(`[effect-governance-imports] scanned_files=${summary.scannedFiles}`);
    yield* Console.log(`[effect-governance-imports] scanned_fences=${summary.scannedFences}`);
    yield* Console.log(`[effect-governance-imports] touched_files=${summary.touchedFiles}`);
    yield* Console.log(`[effect-governance-imports] root_imports_rewritten=${summary.rootImportsRewritten}`);
    yield* Console.log(`[effect-governance-imports] root_exports_rewritten=${summary.rootExportsRewritten}`);
    yield* Console.log(`[effect-governance-imports] emitted_imports=${summary.emittedImports}`);
    yield* Console.log(`[effect-governance-imports] emitted_exports=${summary.emittedExports}`);
    yield* Console.log(`[effect-governance-imports] manual_reviews=${summary.manualReviews.length}`);
    yield* Console.log(`[effect-governance-imports] parser_warnings=${summary.parserWarnings.length}`);
    for (const [moduleSpecifier, count] of R.toEntries(summary.rootSpecifierCounts)) {
      yield* Console.log(`[effect-governance-imports] root_specifier module=${moduleSpecifier} count=${count}`);
    }

    if (!options.write) {
      yield* Console.log("[effect-governance-imports] Run with --write to persist changes.");
    }

    for (const filePath of summary.changedFiles) {
      yield* Console.log(filePath);
    }

    for (const review of summary.manualReviews) {
      yield* Console.log(
        `[effect-governance-imports] manual_review kind=${review.kind} file=${review.file}:${review.line} module=${review.moduleSpecifier} binding=${review.binding} reason=${review.reason}`
      );
    }

    for (const warning of summary.parserWarnings) {
      yield* Console.log(`[effect-governance-imports] parser_warning ${warning}`);
    }

    if (summary.strictFailure) {
      return yield* failWithReportedExit("effect-governance-imports: check failed.");
    }
  })
).pipe(Command.withDescription("Check or rewrite root imports into validated per-module imports"));

const lawsTerseEffectCommand = Command.make(
  "terse-effect",
  {
    write: Flag.Boolean("write").pipe(
      Flag.withDefault(false),
      Flag.withDescription("Persist terse Effect rewrites to disk")
    ),
    check: Flag.Boolean("check").pipe(
      Flag.withDefault(false),
      Flag.withDescription("Fail when terse Effect rewrites are required")
    ),
    exclude: excludeFlag,
    include: includeFlag,
    advisory: Flag.Boolean("advisory").pipe(
      Flag.withDefault(false),
      Flag.withDescription("Report terse-effect candidates as advisory and always exit successfully")
    ),
  },
  Effect.fn(function* ({ write, check, exclude, include, advisory }) {
    const options = TerseEffectCommandOptions.make({ write, check, exclude, include, advisory });
    const summary = yield* runTerseEffectRules(
      TerseEffectRulesOptions.make({
        write: options.write,
        strictCheck: options.check && !options.advisory,
        excludePaths: parseExcludePaths(options.exclude),
        ...includePathsOption(options.include),
      })
    );

    const mode = options.write ? "write" : "dry-run";
    yield* Console.log(`[effect-governance-terse-effect] mode=${mode}`);
    yield* Console.log(`[effect-governance-terse-effect] touched_files=${summary.touchedFiles}`);
    yield* Console.log(`[effect-governance-terse-effect] helper_refs_simplified=${summary.helpersSimplified}`);
    yield* Console.log(`[effect-governance-terse-effect] thunk_helpers_simplified=${summary.thunkHelpersSimplified}`);
    yield* Console.log(`[effect-governance-terse-effect] flow_candidates_detected=${summary.flowCandidatesDetected}`);
    yield* Console.log(
      `[effect-governance-terse-effect] option_object_compaction_candidates_detected=${summary.optionObjectCompactionCandidatesDetected}`
    );
    yield* Console.log(
      `[effect-governance-terse-effect] conditional_optional_object_spread_candidates_detected=${summary.conditionalOptionalObjectSpreadCandidatesDetected}`
    );
    yield* Console.log(
      `[effect-governance-terse-effect] nested_option_match_candidates_detected=${summary.nestedOptionMatchCandidatesDetected}`
    );
    yield* Console.log(
      `[effect-governance-terse-effect] nested_bool_match_candidates_detected=${summary.nestedBoolMatchCandidatesDetected}`
    );
    yield* Console.log(
      `[effect-governance-terse-effect] dual_overload_candidates_detected=${summary.dualOverloadCandidatesDetected}`
    );

    yield* logTerseEffectFileGroup("blocking", summary.blockingFiles, summary.blockingFindings);
    yield* logTerseEffectFileGroup("rewritable", summary.rewritableFiles, summary.rewritableFindings);
    yield* logTerseEffectFileGroup("informational", summary.informationalFiles, summary.informationalFindings);

    if (options.advisory) {
      yield* Console.log("[effect-governance-terse-effect] ADVISORY: candidates never block this invocation.");
    }

    if (!options.write && summary.rewritableFiles.length > 0) {
      yield* Console.log("[effect-governance-terse-effect] Run with --write to persist rewritable helper changes.");
    }

    if (summary.blockingFiles.length > summary.rewritableFiles.length) {
      yield* Console.log("[effect-governance-terse-effect] Manual terse-effect candidates remain after safe rewrites.");
    }

    if (summary.strictFailure) {
      return yield* failWithReportedExit("effect-governance-terse-effect: check failed.");
    }
  })
).pipe(Command.withDescription("Check or rewrite terse Effect helper wrappers"));

const lawsEffectFnCommand = Command.make(
  "effect-fn",
  {
    check: Flag.Boolean("check").pipe(
      Flag.withDefault(false),
      Flag.withDescription("Fail when reusable functions directly return Effect.gen")
    ),
    exclude: excludeFlag,
    include: includeFlag,
  },
  Effect.fn(function* ({ check, exclude, include }) {
    const options = EffectFnCommandOptions.make({ check, exclude, include });
    const summary = yield* runEffectFnRules(
      EffectFnRulesOptions.make({
        strictCheck: options.check,
        excludePaths: parseExcludePaths(options.exclude),
        ...includePathsOption(options.include),
      })
    );

    yield* reportDiagnosticLaw("effect-fn", options.check, summary);
  })
).pipe(Command.withDescription("Check reusable Effect.gen-returning functions use Effect.fn or Effect.fnUntraced"));

const lawCheckFlags = (checkDescription: string) => ({
  check: Flag.Boolean("check").pipe(Flag.withDefault(false), Flag.withDescription(checkDescription)),
  json: Flag.Boolean("json").pipe(
    Flag.withDefault(false),
    Flag.withDescription("Emit the complete law summary as schema-shaped JSON")
  ),
});

const reportLawSummary = Effect.fn("reportLawSummary")(function* (options: {
  readonly prefix: string;
  readonly check: boolean;
  readonly json: boolean;
  readonly summary: unknown;
  readonly counters: ReadonlyArray<readonly [name: string, value: number]>;
  readonly findings: ReadonlyArray<string>;
}) {
  if (options.json) {
    return yield* printCommandJson(options.summary);
  }
  yield* Console.log(`[${options.prefix}] mode=${options.check ? "check" : "report"}`);
  yield* Effect.forEach(options.counters, ([name, value]) => Console.log(`[${options.prefix}] ${name}=${value}`), {
    concurrency: 1,
    discard: true,
  });
  yield* Console.log(`[${options.prefix}] findings=${options.findings.length}`);
  // Not a bare `Console.log`: `Effect.forEach` passes the index too, which it would print.
  yield* Effect.forEach(options.findings, (line) => Console.log(line), { concurrency: 1, discard: true });
});

const lawsMarkdownFencesCommand = Command.make(
  "markdown-fences",
  {
    check: Flag.Boolean("check").pipe(
      Flag.withDefault(false),
      Flag.withDescription("Fail when any guidance Markdown TypeScript fence does not typecheck")
    ),
    path: Flag.String("path").pipe(
      Flag.withDefault(""),
      Flag.withDescription("Check only surface files whose repository-relative path starts with this prefix")
    ),
    json: Flag.Boolean("json").pipe(
      Flag.withDefault(false),
      Flag.withDescription("Emit the complete law summary as schema-shaped JSON")
    ),
  },
  Effect.fn(function* ({ check, json, path }) {
    const summary = yield* runMarkdownFences(
      MarkdownFencesOptions.make({ cwd: process.cwd(), strictCheck: check, pathPrefix: path })
    );
    const counters = [
      `mode=${check ? "check" : "report"}`,
      `scanned_files=${summary.scannedFiles}`,
      `fence_files=${summary.fenceFiles}`,
      `fences=${summary.fences}`,
      `checked=${summary.checkedFences}`,
      `opt_out=${summary.optOutFences}`,
      `generated=${summary.generatedFences}`,
      `failed=${summary.failures.length}`,
      `unreadable=${summary.unreadable.length}`,
    ];

    yield* json
      ? printCommandJson(summary)
      : printLines([
          ...A.map(counters, (counter) => `[effect-governance-markdown-fences] ${counter}`),
          ...A.flatMap(summary.failures, formatMarkdownFenceFailure),
          ...A.map(
            summary.unreadable,
            (diagnostic) =>
              `${diagnostic.path}:${diagnostic.line}:${diagnostic.column}  ${diagnostic.code} ${diagnostic.message}`
          ),
        ]);

    if (summary.strictFailure) {
      return yield* failWithReportedExit("effect-governance-markdown-fences: check failed.");
    }
  })
).pipe(
  Command.withDescription("Typecheck the TypeScript fences of the guidance Markdown surface"),
  Command.provide(MarkdownFenceTypechecker.layer)
);

const lawsPrivateHomePathsCommand = Command.make(
  "private-home-paths",
  lawCheckFlags("Fail when any git-tracked text file records an absolute home path of a non-placeholder user"),
  Effect.fn(function* ({ check, json }) {
    const summary = yield* runPrivateHomePaths(
      PrivateHomePathsOptions.make({ cwd: process.cwd(), strictCheck: check })
    );

    yield* reportLawSummary({
      prefix: "effect-governance-private-home-paths",
      check,
      json,
      summary,
      counters: [
        ["scanned_files", summary.scannedFiles],
        ["skipped_binary_files", summary.skippedBinaryFiles],
        ["exempt_files", summary.exemptFiles],
        ["skipped_exemptions", A.length(summary.skippedExemptions)],
      ],
      findings: A.map(summary.findings, formatPrivateHomePathFinding),
    });
    if (!json) {
      yield* Effect.forEach(
        summary.skippedExemptions,
        (file) =>
          Console.log(
            `[effect-governance-private-home-paths] skipped ${file}: its packet is absent from this checkout`
          ),
        { concurrency: 1, discard: true }
      );
    }

    if (summary.strictFailure) {
      return yield* failWithReportedExit("effect-governance-private-home-paths: check failed.");
    }
  })
).pipe(Command.withDescription("Check git-tracked text files for absolute home paths; record them relative to ~"));

const lawsTrackedShellAllowlistCommand = Command.make(
  "tracked-shell-allowlist",
  lawCheckFlags("Fail when a git-tracked .sh file sits outside the allowed roots and files"),
  Effect.fn(function* ({ check, json }) {
    const summary = yield* runTrackedShellAllowlist(
      TrackedShellAllowlistOptions.make({ cwd: process.cwd(), strictCheck: check })
    );

    yield* reportLawSummary({
      prefix: "effect-governance-tracked-shell-allowlist",
      check,
      json,
      summary,
      counters: [
        ["tracked_shell_files", summary.trackedShellFiles],
        ["allowed_files", summary.allowedFiles],
      ],
      findings: A.map(summary.findings, formatTrackedShellFinding),
    });

    if (summary.strictFailure) {
      return yield* failWithReportedExit("effect-governance-tracked-shell-allowlist: check failed.");
    }
  })
).pipe(Command.withDescription("Check that every git-tracked shell script is on the reviewed allowlist"));

const lawsNoTrackedPythonCommand = Command.make(
  "no-tracked-python",
  lawCheckFlags("Fail when the git index holds a .py, .pyi, .pyw or .ipynb file"),
  Effect.fn(function* ({ check, json }) {
    const summary = yield* runNoTrackedPython(NoTrackedPythonOptions.make({ cwd: process.cwd(), strictCheck: check }));

    yield* reportLawSummary({
      prefix: "effect-governance-no-tracked-python",
      check,
      json,
      summary,
      counters: [["tracked_python_files", summary.trackedPythonFiles]],
      findings: A.map(summary.findings, formatNoTrackedPythonFinding),
    });

    if (summary.strictFailure) {
      return yield* failWithReportedExit("effect-governance-no-tracked-python: check failed.");
    }
  })
).pipe(Command.withDescription("Check that the git index holds no Python source, stub or notebook"));

const lawsNativeRuntimeCommand = Command.make(
  "native-runtime",
  {
    check: Flag.Boolean("check").pipe(
      Flag.withDefault(false),
      Flag.withDescription("Fail when hotspot-scope native-runtime violations remain")
    ),
    exclude: excludeFlag,
    include: includeFlag,
    includePrefix: includePrefixFlag,
  },
  Effect.fn(function* ({ check, exclude, include, includePrefix }) {
    const options = NoNativeRuntimeCommandOptions.make({ check, exclude, include, includePrefix });
    const rejectedPrefixes = A.filter(parseExcludePaths(options.includePrefix), P.not(isRepoRelativeDirectoryPrefix));
    if (A.isReadonlyArrayNonEmpty(rejectedPrefixes)) {
      const message = `laws native-runtime: --include-prefix must name repository-relative directories without "..", a leading "/" or glob characters; rejected: ${A.join(rejectedPrefixes, ", ")}`;
      yield* Console.error(message);
      return yield* failWithReportedExit(message);
    }
    const summary = yield* runNoNativeRuntimeRules(
      NoNativeRuntimeRulesOptions.make({
        strictCheck: options.check,
        excludePaths: parseExcludePaths(options.exclude),
        ...includePathsOption(options.include),
        includePrefixes: parseExcludePaths(options.includePrefix),
      })
    );

    yield* Console.log(`[effect-governance-native-runtime] mode=${options.check ? "check" : "report"}`);
    yield* Console.log(`[effect-governance-native-runtime] scanned_files=${summary.scannedFiles}`);
    yield* Console.log(`[effect-governance-native-runtime] touched_files=${summary.touchedFiles}`);
    yield* Console.log(`[effect-governance-native-runtime] warnings=${summary.warningCount}`);
    yield* Console.log(`[effect-governance-native-runtime] errors=${summary.errorCount}`);
    yield* Console.log(`[effect-governance-native-runtime] allowlisted=${summary.allowlistedCount}`);
    yield* Console.log(
      `[effect-governance-native-runtime] unused_allowlist_entries=${summary.unusedAllowlistEntries.length}`
    );

    for (const diagnostic of summary.diagnostics) {
      yield* Console.log(
        `- [${diagnostic.severity}] ${diagnostic.file}:${diagnostic.line}:${diagnostic.column} ${diagnostic.message}`
      );
    }

    if (summary.strictFailure) {
      return yield* failWithReportedExit("effect-governance-native-runtime: check failed.");
    }
  })
).pipe(Command.withDescription("Run repo-local no-native-runtime parity checks"));

const lawsAllowlistCheckCommand = Command.make(
  "allowlist-check",
  {},
  Effect.fn(function* () {
    const summary = yield* runAllowlistCheck(
      AllowlistCheckOptions.make({
        cwd: process.cwd(),
      })
    );

    yield* reportAllowlistCheckSummary(summary);

    if (!summary.ok) {
      return yield* failWithReportedExit("effect-governance-allowlist-check: check failed.");
    }
  })
).pipe(Command.withDescription("Validate the Effect governance allowlist document"));

/**
 * Laws command group.
 *
 * **Example** (Reference the laws command group)
 *
 * ```ts
 * console.log("lawsCommand")
 * ```
 *
 * @category utilities
 * @since 0.0.0
 */
export const lawsCommand = Command.make("laws", {}, () =>
  printLines([
    "Effect governance commands:",
    "- bun run beep laws effect-imports --check",
    "- bun run beep laws effect-imports --write",
    "- bun run beep laws native-runtime --check",
    "- bun run beep laws effect-fn --check",
    "- bun run beep laws markdown-fences --check",
    "- bun run beep laws no-tracked-python --check",
    "- bun run beep laws private-home-paths --check",
    "- bun run beep laws tracked-shell-allowlist --check",
    "- bun run beep laws terse-effect --check",
    "- bun run beep laws terse-effect --write",
    "- bun run beep laws allowlist-check",
  ])
).pipe(
  Command.withDescription("Effect governance validation and migration commands"),
  Command.withSubcommands([
    lawsEffectImportsCommand,
    lawsNativeRuntimeCommand,
    lawsEffectFnCommand,
    lawsMarkdownFencesCommand,
    lawsNoTrackedPythonCommand,
    lawsPrivateHomePathsCommand,
    lawsTrackedShellAllowlistCommand,
    lawsTerseEffectCommand,
    lawsAllowlistCheckCommand,
  ])
) as Command.Command<"laws", {}, {}, never, never>;
