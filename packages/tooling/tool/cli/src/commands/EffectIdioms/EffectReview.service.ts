/**
 * The second look at finished Effect code: print a review, try one
 * suggestion on a copy of its file, and keep the workstation record of runs,
 * suggestions and answers.
 *
 * **Details**
 *
 * The step is advice only, so what fails on the machine never fails the
 * caller: a suggestion that could not be judged is `not-tried`, and a record
 * line that could not be written is a warning.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { $RepoCliId } from "@beep/identity/packages";
import { runCaptured } from "@beep/repo-cli-kit/process/StepExec";
import { JsonStringCodec } from "@beep/repo-cli-kit/schema/JsonCodec";
import { createTSMorphService, TSMorphService } from "@beep/repo-utils/TSMorph/index";
import * as A from "effect/Array";
import * as Config from "effect/Config";
import * as Console from "effect/Console";
import * as Context from "effect/Context";
import * as SecureRandom from "effect/crypto/SecureRandom";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Hex from "effect/encoding/Hex";
import * as FileSystem from "effect/FileSystem";
import { flow, identity, pipe } from "effect/Function";
import * as Layer from "effect/Layer";
import * as Num from "effect/Number";
import * as O from "effect/Option";
import * as Order from "effect/Order";
import * as Path from "effect/Path";
import * as R from "effect/Record";
import * as Result from "effect/Result";
import * as S from "effect/Schema";
import * as Str from "effect/String";
import { Project } from "ts-morph";
import { makeJsonLinesStore } from "../../internal/state/JsonLinesStore.ts";
import { repositoryJsonLinesFileName, resolveWorkstationStateDir } from "../../internal/state/WorkstationState.ts";
import { EffectFnRulesOptions, runEffectFnRules } from "../Laws/EffectFn.ts";
import { FrozenGrantSetRulesOptions, runFrozenGrantSetRules } from "../Laws/FrozenGrantSet.ts";
import { LawScanProject } from "../Laws/internal/LawScan.ts";
import { NoNativeRuntimeRulesOptions, runNoNativeRuntimeRules } from "../Laws/NoNativeRuntime.ts";
import { runTerseEffectRules, TerseEffectRulesOptions } from "../Laws/TerseEffect.ts";
import { sessionHarness } from "../Session/SessionLedger.service.ts";
import { detectCheckoutRepository } from "../Yeet/internal/ProvenanceFooter.ts";
import { EFFECT_CHANGES_FILE } from "./EffectChanges.extract.ts";
import { EffectIdiomsError } from "./EffectIdioms.errors.ts";
import { readEffectChange } from "./EffectReview.extract.ts";
import { EffectAdviceLine, EffectAdviceLineJson, EffectOutcome, EffectProblem } from "./EffectReview.model.ts";
import { EFFECT_READER_PAGE, renderEffectReview } from "./EffectReview.render.ts";
import type { Git } from "@beep/git/Git";
import type * as Digest from "effect/crypto/Digest";
import type * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";
import type { EffectAnswer, EffectSuggestion } from "./EffectReview.model.ts";

const $I = $RepoCliId.create("commands/EffectIdioms/EffectReview.service");

const TryProjectConfigJson = JsonStringCodec(
  S.Struct({
    extends: S.String,
    files: S.Array(S.String),
    include: S.Array(S.String),
    compilerOptions: S.Struct({
      noEmit: S.Boolean,
      composite: S.Boolean,
      incremental: S.Boolean,
      declaration: S.Boolean,
      declarationMap: S.Boolean,
      tsBuildInfoFile: S.Null,
      rootDir: S.String,
      rootDirs: S.Array(S.String),
    }),
  }).pipe(
    $I.annoteSchema("TryProjectConfig", {
      description: "The tsconfig that type-checks one file as it stands and with a suggestion applied.",
    })
  )
);

const TYPE_FINDING =
  /^(before|after)\/[^\n]*?\((\d+),\d+\): \w+ (TS\d+): ([^\n]*(?:\n(?![^\n]*\(\d+,\d+\): \w+ TS\d+: )[^\n]*)*)/gm;

const TYPESCRIPT_FILE = /\.tsx?$/;

const TYPE_CHECK_TIMEOUT = "2 minutes";

type Problems = ReadonlyArray<EffectProblem>;

type Texts = { readonly before: string; readonly after: string };

type EditedPart = Texts & { readonly kept: string };

type EditedFile = { readonly texts: Texts; readonly parts: ReadonlyArray<EditedPart> };

type AdviceServices =
  | ChildProcessSpawner.ChildProcessSpawner
  | Digest.Digest
  | FileSystem.FileSystem
  | Git
  | Path.Path
  | SecureRandom.SecureRandom;

const applyEdits = (text: string, edits: EffectSuggestion["edits"]): Result.Result<EditedFile, string> => {
  const located = A.sortWith(
    A.getSomes(
      A.map(edits, ({ oldText, newText }) =>
        O.map(O.all({ start: Str.indexOf(oldText)(text), last: Str.lastIndexOf(oldText)(text) }), (at) => ({
          ...at,
          oldText,
          newText,
        }))
      )
    ),
    (edit) => edit.start,
    Order.Number
  );
  if (A.length(located) < A.length(edits)) {
    return Result.fail("an oldText does not stand in the file");
  }
  if (A.some(located, ({ start, last }) => start !== last)) {
    return Result.fail("an oldText stands more than once in the file");
  }
  const [end, parts] = A.mapAccum(located, 0, (from, { start, oldText, newText }) => [
    start + Str.length(oldText),
    { overlaps: start < from, kept: Str.slice(from, start)(text), before: oldText, after: newText },
  ]);
  if (A.some(parts, ({ overlaps }) => overlaps)) {
    return Result.fail("two edits overlap");
  }
  const edited = A.join([...A.map(parts, ({ kept, after }) => `${kept}${after}`), Str.slice(end)(text)], "");
  return edited === text
    ? Result.fail("the edits change nothing")
    : Result.succeed({ texts: { before: text, after: edited }, parts });
};

const lineBreaksIn = (text: string): number => A.length(Str.split(text, "\n")) - 1;

const placesIn = (parts: ReadonlyArray<EditedPart>, tree: keyof Texts): ((line: number) => string) => {
  const start = { edit: 0, first: 1, last: 1 };
  const spans = A.scan(parts, start, (previous, part) => {
    const first = previous.last + lineBreaksIn(part.kept);
    return {
      edit: first > previous.last ? previous.edit + 1 : previous.edit,
      first,
      last: first + lineBreaksIn(part[tree]),
    };
  });
  return (line) => {
    const { edit, last } = A.reduce(spans, start, (found, span) => (span.first <= line ? span : found));
    return `${edit}:${Num.max(0, line - last)}`;
  };
};

const newProblems = ({ parts }: EditedFile, before: Problems, after: Problems): Problems => {
  const byPlace = (tree: keyof Texts) => {
    const placeOf = placesIn(parts, tree);
    return A.groupBy(({ rule, line, message }: EffectProblem) => `${placeOf(line)} ${rule} ${message}`);
  };
  const known = byPlace("before")(before);
  return A.flatMap(R.toEntries(byPlace("after")(after)), ([key, found]) =>
    A.drop(found, A.length(O.getOrElse(R.get(known, key), A.empty<EffectProblem>)))
  );
};

const nearestConfig: (
  repoRoot: string,
  directory: string
) => Effect.Effect<string, EffectIdiomsError, FileSystem.FileSystem | Path.Path> = Effect.fnUntraced(
  function* (repoRoot, directory) {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const config = path.join(directory, "tsconfig.json");
    const exists = yield* fs.exists(config).pipe(EffectIdiomsError.mapError("could not look for a tsconfig.json"));
    return exists || directory === repoRoot ? config : yield* nearestConfig(repoRoot, path.dirname(directory));
  }
);

const typeProblems = Effect.fn("EffectReview.typeProblems")(
  function* (repoRoot: string, file: string, edited: EditedFile) {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const staging = path.join(repoRoot, ".beep");
    yield* fs.makeDirectory(staging, { recursive: true });
    const directory = yield* fs.makeTempDirectoryScoped({ directory: staging, prefix: "effect-try-" });
    const config = yield* nearestConfig(repoRoot, path.dirname(path.join(repoRoot, file)));
    yield* Effect.forEach(
      R.toEntries(edited.texts),
      ([tree, text]) =>
        fs
          .makeDirectory(path.dirname(path.join(directory, tree, file)), { recursive: true })
          .pipe(Effect.andThen(fs.writeFileString(path.join(directory, tree, file), text))),
      { concurrency: 1, discard: true }
    );
    const root = path.relative(directory, repoRoot);
    const project = yield* TryProjectConfigJson.encode({
      extends: path.relative(directory, config),
      files: [`before/${file}`, `after/${file}`],
      include: [],
      compilerOptions: {
        noEmit: true,
        composite: false,
        incremental: false,
        declaration: false,
        declarationMap: false,
        tsBuildInfoFile: null,
        rootDir: root,
        rootDirs: ["before", "after", root],
      },
    });
    yield* fs.writeFileString(path.join(directory, "tsconfig.json"), project);
    const { exitCode, output } = yield* runCaptured({
      command: path.join(repoRoot, "node_modules", ".bin", "tsrs"),
      args: ["-p", "tsconfig.json", "--pretty", "false"],
      cwd: directory,
      source: "merge",
      timeout: TYPE_CHECK_TIMEOUT,
    });
    if (exitCode !== 0 && !Str.includes("): error TS")(output)) {
      return yield* EffectIdiomsError.new(`the type check exited ${exitCode}: ${Str.trim(output)}`);
    }
    const found = A.map(
      A.fromIterable(Str.matchAll(TYPE_FINDING)(output)),
      ([, tree, line, rule = "", message = ""]) => ({
        tree,
        problem: EffectProblem.make({
          rule,
          line: Number(line),
          message: pipe(
            message,
            Str.replaceAll(`${directory}/before/`, ""),
            Str.replaceAll(`${directory}/after/`, ""),
            Str.replaceAll(`${repoRoot}/`, ""),
            Str.replace(/\s*\n\s*/g, " "),
            Str.trim
          ),
        }),
      })
    );
    const problemsIn = (wanted: keyof Texts): Problems =>
      A.map(
        A.filter(found, ({ tree }) => tree === wanted),
        ({ problem }) => problem
      );
    return newProblems(edited, problemsIn("before"), problemsIn("after"));
  },
  Effect.scoped,
  EffectIdiomsError.mapError("could not type-check the copy")
);

const lawProblems = Effect.fn("EffectReview.lawProblems")(function* (repoRoot: string, file: string, text: string) {
  const path = yield* Path.Path;
  const project = new Project({
    skipAddingFilesFromTsConfig: true,
    skipFileDependencyResolution: true,
    compilerOptions: { noResolve: true },
  });
  project.createSourceFile(path.join(repoRoot, file), text, { overwrite: true });
  const options = { strictCheck: true, includePaths: [file] };
  const scan = Effect.gen(function* () {
    const terse = yield* runTerseEffectRules(TerseEffectRulesOptions.make({ includePaths: [file] }));
    const native = yield* runNoNativeRuntimeRules(NoNativeRuntimeRulesOptions.make(options));
    const frozen = yield* runFrozenGrantSetRules(FrozenGrantSetRulesOptions.make(options));
    const effectFn = yield* runEffectFnRules(EffectFnRulesOptions.make(options));
    return [
      ...A.map(terse.blockingFindings, (finding) => ({
        rule: "terse-effect",
        line: Number(Str.split(finding, ":")[1]),
        message: Str.replace(/^\S+ /, "")(finding),
      })),
      ...A.map(native.diagnostics, ({ line, message }) => ({ rule: "native-runtime", line, message })),
      ...A.map(frozen.diagnostics, ({ line, message }) => ({ rule: "frozen-grant-set", line, message })),
      ...A.map(effectFn.diagnostics, ({ line, message }) => ({ rule: "effect-fn", line, message })),
    ];
  });
  const findings = yield* scan.pipe(
    Effect.provideService(LawScanProject, { project, repoRoot }),
    Effect.provideServiceEffect(TSMorphService, createTSMorphService())
  );
  return A.map(findings, (finding) => EffectProblem.make(finding));
}, EffectIdiomsError.mapError("could not run the package laws"));

const judge = Effect.fn("EffectReview.judge")(
  function* (repoRoot: string, file: string, edited: EditedFile) {
    const types = yield* typeProblems(repoRoot, file, edited);
    const lawsBefore = yield* lawProblems(repoRoot, file, edited.texts.before);
    const lawsAfter = yield* lawProblems(repoRoot, file, edited.texts.after);
    const problems = A.appendAll(types, newProblems(edited, lawsBefore, lawsAfter));
    return A.isReadonlyArrayNonEmpty(problems)
      ? EffectOutcome.cases.dropped.make({ problems })
      : EffectOutcome.cases.kept.make({});
  },
  Effect.catchDefect((defect) => Effect.fail(EffectIdiomsError.fromCause(defect, "the check broke off"))),
  (effect, repoRoot) =>
    Effect.catch(effect, (error) =>
      Effect.succeed(
        EffectOutcome.cases["not-tried"].make({ reason: Str.replaceAll(`${repoRoot}/`, "")(error.message) })
      )
    )
);

const tryOnCopy = Effect.fn("EffectReview.tryOnCopy")(function* (repoRoot: string, suggestion: EffectSuggestion) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const root = yield* fs.realPath(repoRoot).pipe(EffectIdiomsError.mapError("could not read the repository root"));
  const absolute = path.resolve(root, suggestion.file);
  const real = yield* fs.realPath(absolute).pipe(Effect.orElseSucceed(() => absolute));
  const file = path.relative(root, real);
  if (O.isNone(path.resolveWithin(root, file))) {
    return yield* EffectIdiomsError.new(`${suggestion.file} is outside the repository`);
  }
  const notTried = (reason: string) => ({ file, outcome: EffectOutcome.cases["not-tried"].make({ reason }) });
  if (!TYPESCRIPT_FILE.test(file)) {
    return notTried("the file is not TypeScript");
  }
  const before = yield* Effect.result(fs.readFileString(real));
  if (Result.isFailure(before)) {
    return notTried(before.failure.reason._tag === "NotFound" ? "there is no such file" : "the file could not be read");
  }
  const edited = applyEdits(before.success, suggestion.edits);
  return Result.isFailure(edited)
    ? notTried(edited.failure)
    : { file, outcome: yield* judge(root, file, edited.success) };
});

const openRecord = Effect.fn("EffectReview.openRecord")(function* (repoRoot: string) {
  const repository = yield* detectCheckoutRepository(repoRoot);
  const home = yield* Config.option(Config.String("HOME"));
  const withoutHome = O.match(
    O.filter(home, (directory) => Str.length(directory) > 1),
    { onNone: () => identity<string>, onSome: (directory) => Str.replaceAll(directory, "~") }
  );
  const directory = yield* resolveWorkstationStateDir({
    override: "BEEP_EFFECT_ADVICE_STATE_ROOT",
    store: "effect-advice",
  });
  const store = yield* makeJsonLinesStore({
    directory,
    fileName: repositoryJsonLinesFileName,
    partitionOf: (_line: EffectAdviceLine) => repository,
    encode: flow(
      EffectAdviceLineJson.encode,
      Effect.map(withoutHome),
      EffectIdiomsError.mapError("could not encode the record line")
    ),
    decodeOption: EffectAdviceLineJson.decodeOption,
    onPlatformError: (cause) => EffectIdiomsError.fromCause(cause, "could not read or write the advice record"),
    label: { scope: "effect-idioms", noun: "advice" },
  });
  return { append: store.append, list: store.list(repository) };
}, EffectIdiomsError.mapError("could not open the advice record"));

const warnNotRecorded = (error: EffectIdiomsError) => Console.warn(`[effect-idioms] not recorded: ${error.message}`);

const record = Effect.fn("EffectReview.record")(function* (repoRoot: string, line: EffectAdviceLine) {
  const advice = yield* openRecord(repoRoot);
  yield* advice.append(line);
}, Effect.catch(warnNotRecorded));

const holdsSuggestion = Effect.fn("EffectReview.holdsSuggestion")(function* (repoRoot: string, id: string) {
  const advice = yield* openRecord(repoRoot);
  const lines = yield* advice.list;
  return A.some(lines, (line) => EffectAdviceLine.guards.suggestion(line) && line.id === id);
});

/**
 * Print a review, try a suggestion on a copy of its file, and answer it.
 *
 * **Details**
 *
 * `review` returns the text to print. `tryOut` returns the recorded
 * suggestion with its id and outcome, and fails for a file outside the
 * repository. `answer` fails for an id the record does not hold, and warns
 * when the record cannot be read or written.
 *
 * **Example** (Ask for the service)
 *
 * ```ts import.meta.vitest name="Ask for the service"
 * import { EffectReview } from "@beep/repo-cli/commands/EffectIdioms"
 * import * as Effect from "effect/Effect"
 * import * as O from "effect/Option"
 *
 * const text = EffectReview.use((service) => service.review(process.cwd(), O.none()))
 * Effect.isEffect(text) // => true
 * ```
 *
 * @category services
 * @since 0.0.0
 */
export class EffectReview extends Context.Service<
  EffectReview,
  {
    readonly review: (repoRoot: string, since: O.Option<string>) => Effect.Effect<string, EffectIdiomsError>;
    readonly tryOut: (
      repoRoot: string,
      suggestion: EffectSuggestion
    ) => Effect.Effect<typeof EffectAdviceLine.cases.suggestion.Type, EffectIdiomsError>;
    readonly answer: (repoRoot: string, id: string, answer: EffectAnswer) => Effect.Effect<void, EffectIdiomsError>;
  }
>()($I`EffectReview`) {
  /**
   * The live service over git, the file system, the repository's `tsrs` and
   * the workstation record.
   *
   * **Example** (Provide the live service)
   *
   * ```ts import.meta.vitest name="Provide the live service"
   * import { EffectReview } from "@beep/repo-cli/commands/EffectIdioms"
   * import * as Layer from "effect/Layer"
   *
   * Layer.isLayer(EffectReview.layer) // => true
   * ```
   *
   * @category layers
   * @since 0.0.0
   */
  static readonly layer: Layer.Layer<EffectReview, never, AdviceServices> = Layer.effect(
    EffectReview,
    Effect.gen(function* () {
      const context = yield* Effect.context<AdviceServices>();
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const random = yield* SecureRandom.SecureRandom;
      const readReference = (repoRoot: string, file: string) =>
        fs.readFileString(path.join(repoRoot, file)).pipe(EffectIdiomsError.mapError(`could not read ${file}`));
      return EffectReview.of({
        review: Effect.fn("EffectReview.review")(function* (repoRoot, since) {
          const change = yield* readEffectChange(repoRoot, since);
          const page = yield* readReference(repoRoot, EFFECT_READER_PAGE);
          const changes = yield* readReference(repoRoot, EFFECT_CHANGES_FILE);
          const { text, files, addedLines } = renderEffectReview(change, { page, changes });
          if (files > 0) {
            const at = yield* DateTime.now;
            const { harness } = yield* sessionHarness;
            const run = EffectAdviceLine.cases.run.make({ at, harness, source: change.source, files, addedLines });
            yield* record(repoRoot, run);
          }
          return text;
        }, Effect.provideContext(context)),
        tryOut: Effect.fn("EffectReview.tryOut")(function* (repoRoot, suggestion) {
          const tried = yield* tryOnCopy(repoRoot, suggestion);
          const bytes = yield* random.randomBytes(4);
          const id = Hex.encode(bytes);
          const at = yield* DateTime.now;
          const line = EffectAdviceLine.cases.suggestion.make({ ...suggestion, ...tried, id, at });
          yield* record(repoRoot, line);
          return line;
        }, Effect.provideContext(context)),
        answer: Effect.fn("EffectReview.answer")(function* (repoRoot, id, answer) {
          const held = yield* Effect.result(holdsSuggestion(repoRoot, id));
          if (Result.isFailure(held)) {
            return yield* warnNotRecorded(held.failure);
          }
          if (!held.success) {
            return yield* EffectIdiomsError.new(`the record holds no suggestion ${id}`);
          }
          const at = yield* DateTime.now;
          yield* record(repoRoot, EffectAdviceLine.cases.answer.make({ id, at, answer }));
        }, Effect.provideContext(context)),
      });
    })
  );
}
