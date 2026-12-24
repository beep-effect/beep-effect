import { Git } from "@beep/git/Git";
import {
  CommandNodeWitness,
  classifyKnowledgeSpan,
  decodeKnowledgeDoctorReportJson,
  decodeKnowledgeUtf8,
  EvaluationResolved,
  encodeKnowledgeDoctorReportJson,
  extractKnowledgeDocumentSpans,
  KNOWLEDGE_CLI_GLOBAL_FLAGS,
  KNOWLEDGE_DOCTOR_EVALUATORS,
  KNOWLEDGE_SPAN_CLASSIFICATION_RULES,
  KnowledgeCommandsEvaluator,
  KnowledgePathsEvaluator,
  KnowledgeSpan,
  KnowledgeSpanClass,
  KnowledgeTrackedEntry,
  knowledgeCounterfactualVerdicts,
  makeKnowledgeDoctorMemoryTree,
  makeKnowledgeDoctorTreePaths,
  makeKnowledgeTreeEntryIndex,
  overlayWithout,
  ProducerWitness,
  scanKnowledgeDoctorTree,
  TreeEntryWitness,
} from "@beep/repo-cli/commands/Knowledge";
import { knowledgeDoctorCommand } from "@beep/repo-cli/commands/Knowledge/Knowledge.command";
import { KnowledgeCommandSurface, renderKnowledgeDoctorHumanReport } from "@beep/repo-cli/test/Knowledge";
import { productLeaves } from "@beep/repo-cli-kit/ProductLeaves";
import { findRepoRoot } from "@beep/repo-utils";
import { it } from "@beep/test-runner";
import { fcRuns } from "@beep/test-utils";
import { NodeCrypto, NodeServices } from "@effect/platform-node";
import { assert, describe } from "@effect/vitest";
import { assertNone, assertTrue } from "@effect/vitest/utils";
import * as A from "effect/Array";
import * as Console from "effect/Console";
import * as Context from "effect/Context";
import * as Command from "effect/cli/Command";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as O from "effect/Option";
import * as Path from "effect/Path";
import * as ChildProcess from "effect/process/ChildProcess";
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";
import * as R from "effect/Record";
import * as S from "effect/Schema";
import * as Str from "effect/String";
import * as TestConsole from "effect/testing/TestConsole";
import { temporaryWorkingDirectory } from "./support/CommandTest.ts";
import type {
  KnowledgeCounterfactualVerdict,
  KnowledgeDoctorMemoryTreeInput,
  KnowledgeDoctorReport,
  KnowledgeDoctorTree,
  KnowledgeEvaluator,
  KnowledgeFindingKind,
} from "@beep/repo-cli/commands/Knowledge";
import type * as HashSet from "effect/HashSet";

const testLayer = Layer.provideMerge(Git.layer, Layer.mergeAll(NodeServices.layer, NodeCrypto.layer));

const CITED = "1111111111111111111111111111111111111111";
const FOREIGN = "2222222222222222222222222222222222222222";
const FENCE = "```";
const TILDES = "~~~";

const encodeJson = S.encodeUnknownEffect(S.fromJsonString(S.Unknown));
const decodeConsoleLines = S.decodeUnknownEffect(S.Array(S.String));

const commandTreeOf = (value: unknown) =>
  Effect.flatMap(encodeJson(value), KnowledgeCommandSurface.decodeCurrentCommandTree).pipe(Effect.asSome);

const flag = (name: string, aliases: ReadonlyArray<string> = [], negatable = false) => ({ name, aliases, negatable });

const FIXTURE_SURFACE = {
  name: "beep-cli",
  alias: null,
  options: [],
  children: [
    {
      name: "knowledge",
      alias: "k",
      options: [],
      children: [
        {
          name: "refs",
          alias: null,
          options: [flag("tree"), flag("json", ["j"], true), flag("verbose", ["v"], true)],
          children: [],
        },
        { name: "census", alias: null, options: [], children: [] },
      ],
    },
    {
      name: "goals",
      alias: null,
      options: [],
      children: [
        { name: "doctor", alias: null, options: [], children: [] },
        { name: "index", alias: null, options: [], children: [] },
      ],
    },
    { name: "legacy", alias: null, children: [] },
  ],
};

const memoryTree = Effect.fnUntraced(function* (input: KnowledgeDoctorMemoryTreeInput) {
  const commandTree = yield* commandTreeOf(FIXTURE_SURFACE);
  return makeKnowledgeDoctorMemoryTree({ commandTree, ...input });
});

const kinds = (report: KnowledgeDoctorReport): ReadonlyArray<KnowledgeFindingKind> =>
  A.map(report.findings, (row) => row.finding.kind);

const subjects = (report: KnowledgeDoctorReport, kind: KnowledgeFindingKind): ReadonlyArray<string> =>
  A.sort(
    A.map(
      A.filter(report.findings, (row) => row.finding.kind === kind),
      (row) => row.finding.subject
    ),
    Str.Order
  );

const spansOf = (documentPath: string, text: string) => extractKnowledgeDocumentSpans(documentPath, text).spans;

const doc = (...lines: ReadonlyArray<string>): string => A.join(lines, "\n");

const verdictNames = (verdicts: ReadonlyArray<KnowledgeCounterfactualVerdict>) =>
  A.map(verdicts, (verdict) => `${verdict.verdict} ${verdict.span.raw} ${verdict.witness._tag}`);

describe("knowledge doctor classification rule table", () => {
  it.effect.prop(
    "is total and ordered: generated, then archival-with-valid-citation, then live, then unclassified",
    { span: KnowledgeSpan, valid: S.Boolean },
    ({ span, valid }) =>
      Effect.sync(() => {
        const validCitation = valid ? O.some(CITED) : O.none();
        const expected = O.isSome(span.generatedBy)
          ? "generated-example"
          : span.surface === "archival" && valid
            ? "historical-with-commit"
            : span.surface === "live"
              ? "verified"
              : "unclassified";
        const spanClass = classifyKnowledgeSpan({ span: KnowledgeSpan.make(span), validCitation });
        assert.strictEqual(spanClass, expected);
        assert.isTrue(KnowledgeSpanClass.is[spanClass](spanClass));
        assert.isTrue(A.some(KNOWLEDGE_SPAN_CLASSIFICATION_RULES, (row) => row.spanClass === spanClass));
      }),
    { arbitrary: fcRuns(200) }
  );

  it.effect.prop(
    "never moves a live span off the scanned tree, whatever citation covers it",
    { span: KnowledgeSpan },
    ({ span }) =>
      Effect.sync(() => {
        const live = KnowledgeSpan.make({ ...span, surface: "live", generatedBy: O.none() });
        assert.strictEqual(classifyKnowledgeSpan({ span: live, validCitation: O.some(CITED) }), "verified");
      }),
    { arbitrary: fcRuns(100) }
  );
});

describe("knowledge doctor span extraction", () => {
  it.effect(
    "reads only prose: unmarked, tilde, and nested fences are decoys",
    Effect.fnUntraced(function* () {
      const spans = spansOf(
        "docs/guide.md",
        doc(
          "`goals/INDEX.md` in prose",
          FENCE,
          "`goals/missing-in-fence.md`",
          "bun run beep nope",
          FENCE,
          TILDES,
          "`goals/missing-in-tilde.md`",
          TILDES,
          "````md",
          FENCE,
          "`goals/missing-in-nested.md`",
          FENCE,
          "````",
          "`docs/after.md` after"
        )
      );
      assert.deepStrictEqual(
        A.map(spans, (span) => span.raw),
        ["goals/INDEX.md", "docs/after.md"]
      );
    })
  );

  it.effect(
    "takes beep:generated only from a fence info string, never from prose or a comment inside a fence",
    Effect.fnUntraced(function* () {
      const spans = spansOf(
        "docs/guide.md",
        doc(
          "prose mention: `beep:generated=producer://goals/index` and ``` text beep:generated=x ```",
          `${FENCE}text`,
          "<!-- beep:generated=producer://smuggled -->",
          FENCE,
          `${TILDES}text beep:generated=producer://unknown/thing`,
          "`goals/missing.md`",
          TILDES
        )
      );
      assert.deepStrictEqual(
        A.map(spans, (span) => [span.form, span.raw, O.getOrNull(span.generatedBy)]),
        [["generated-fence", "producer://unknown/thing", "producer://unknown/thing"]]
      );
    })
  );

  it.effect(
    "does not read a reflowed span broken across lines",
    Effect.fnUntraced(function* () {
      const spans = spansOf("docs/guide.md", doc("run `bun run", "beep nope` or `goals/", "missing.md`"));
      assert.deepStrictEqual(spans, []);
    })
  );

  it.effect(
    "scopes a block citation to exactly the next block, and a frontmatter citation to the document",
    Effect.fnUntraced(function* () {
      const extraction = extractKnowledgeDocumentSpans(
        "goals/demo/history/notes.md",
        doc(
          "---",
          `beep-historical: ${FOREIGN}`,
          "---",
          `<!-- beep:historical commit=${CITED} -->`,
          "",
          "`goals/a.md` first line of the block",
          "`goals/b.md` still the block",
          "",
          "`goals/c.md` next block",
          `<!-- beep:historical commit=${CITED} -->`,
          FENCE,
          "not a span",
          FENCE,
          "`goals/d.md` after the fence"
        )
      );
      assert.deepStrictEqual(
        A.map(extraction.spans, (span) => [span.raw, O.getOrNull(O.map(span.citation, (citation) => citation.form))]),
        [
          ["goals/a.md", "block"],
          ["goals/b.md", "block"],
          ["goals/c.md", "document"],
          ["goals/d.md", "document"],
        ]
      );
      assert.deepStrictEqual(
        A.map(extraction.markers, (marker) => [marker.form, marker.line]),
        [
          ["document", 2],
          ["block", 4],
          ["block", 10],
        ]
      );
    })
  );

  it.effect(
    "reads the frontmatter citation only from a closed YAML block, numbering the key as a document line",
    Effect.fnUntraced(function* () {
      const documentMarkers = (text: string) =>
        A.map(
          A.filter(
            extractKnowledgeDocumentSpans("docs/guide.md", text).markers,
            (marker) => marker.form === "document"
          ),
          (marker) => [marker.commit, marker.line]
        );
      assert.deepStrictEqual(documentMarkers(doc("---", "title: t", `beep-historical: "${FOREIGN}"`, "---")), [
        [FOREIGN, 3],
      ]);
      assert.deepStrictEqual(documentMarkers(`---\r\ntitle: t\r\nbeep-historical: ${FOREIGN}\r\n---\r\n`), [
        [FOREIGN, 3],
      ]);
      // No closing fence is no frontmatter block (the shared FrontmatterSource grammar).
      assert.deepStrictEqual(documentMarkers(doc("---", `beep-historical: ${FOREIGN}`, "", "Body.")), []);
      assert.deepStrictEqual(documentMarkers(doc("---json", `beep-historical: ${FOREIGN}`, "---")), []);
      assert.deepStrictEqual(documentMarkers(doc("---", "title: t", "---", `beep-historical: ${FOREIGN}`)), []);
    })
  );

  it.effect(
    "reads an assertion only from a whole comment line: quoted, fenced, and mid-line markers are syntax",
    Effect.fnUntraced(function* () {
      const quoted = "Write `<!-- beep:assert path-exists docs/quoted.md -->` to assert a path.";
      const spans = spansOf(
        "docs/guide.md",
        doc(
          quoted,
          FENCE,
          "<!-- beep:assert path-exists docs/fenced.md -->",
          FENCE,
          "Prose then <!-- beep:assert path-exists docs/mid-line.md --> mid-line.",
          "<!-- beep:assert path-exists docs/real.md -->",
          "",
          "    <!-- beep:assert path-exists docs/code-indented.md -->",
          "\t<!-- beep:assert path-exists docs/tab-indented.md -->",
          "",
          "   <!-- beep:assert path-exists docs/three-spaces.md -->"
        )
      );
      // Four spaces or a tab make a CommonMark indented code block; three spaces still assert.
      assert.deepStrictEqual(
        A.map(spans, (span) => [span.form, span.raw, span.location.line, span.location.column]),
        [
          ["path-assertion", "docs/real.md", 6, 1],
          ["path-assertion", "docs/three-spaces.md", 11, 4],
        ]
      );
      // Counterfactual: the pre-fix unanchored pattern read the quoted marker as an assertion.
      assert.isNotNull(/<!-- beep:assert path-exists ([^\s]+) -->/u.exec(quoted));
    })
  );

  it.effect(
    "never reads an arrow chain of commands as one command span",
    Effect.fnUntraced(function* () {
      const spans = spansOf(
        "docs/guide.md",
        doc(
          "`bun run beep yeet repair → verify → publish --pr → monitor`",
          "`bun run beep yeet repair -> verify -> publish --pr -> monitor`",
          "`bun run beep yeet publish --pr`",
          '`bun run beep create-package demo --description "Doc→KG→eval"`'
        )
      );
      // An arrow inside one argument is not a chain: that invocation is still probed.
      assert.deepStrictEqual(
        A.map(spans, (span) => [span.form, span.raw]),
        [
          ["command", "bun run beep yeet publish --pr"],
          ["command", 'bun run beep create-package demo --description "Doc→KG→eval"'],
        ]
      );
    })
  );

  it.effect(
    "reads a spaced arrow inside a quoted argument as one command, and still drops real chains",
    Effect.fnUntraced(function* () {
      const spans = spansOf(
        "docs/guide.md",
        doc(
          '`bun run beep create-package demo --description "Doc → KG"`',
          "`bun run beep create-package demo --description 'Doc -> KG'`",
          "`bun run beep yeet repair → verify → publish --pr`",
          '`bun run beep yeet repair "a" → verify`',
          '`bun run beep create-package demo --description "Doc → KG`'
        )
      );
      assert.deepStrictEqual(
        A.map(spans, (span) => [span.form, span.raw]),
        [
          ["command", 'bun run beep create-package demo --description "Doc → KG"'],
          ["command", "bun run beep create-package demo --description 'Doc -> KG'"],
        ]
      );
    })
  );
});

describe("knowledge doctor scan", () => {
  it.layer(testLayer, { timeout: "30 seconds" })((it) => {
    it.effect(
      "normalizes alternate path spellings exactly as Stage 1 does and stays case-sensitive",
      Effect.fnUntraced(function* () {
        const nfdName = Str.normalize("NFD")("goals/café.md");
        const tree = yield* memoryTree({
          files: {
            "goals/sub/README.md": "x",
            "goals/café.md": "x",
            "docs/guide.md": doc(
              "`./sibling.md`",
              "`goals/sub/`",
              "`goals//sub/README.md`",
              `\`${nfdName}\``,
              "`goals/sub%20space.md`",
              "`goals/SUB/README.md`",
              "`Goals/sub/README.md`"
            ),
            "docs/sibling.md": "x",
          },
        });
        const report = yield* scanKnowledgeDoctorTree(tree);
        assert.deepStrictEqual(subjects(report, "broken-tracked-path"), [
          "repo-path:goals/SUB/README.md",
          "repo-path:goals/sub%20space.md",
        ]);
        assert.strictEqual(report.spanCounts.verified, 6);
      })
    );

    it.effect(
      "evaluates commands, options, aliases, negation, globals, and end-of-options through the static surface",
      Effect.fnUntraced(function* () {
        const tree = yield* memoryTree({
          files: {
            "docs/guide.md": doc(
              "`bun run beep knowledge refs --tree HEAD --json`",
              "`bun run beep k refs -j --verbose`",
              "`bun run beep knowledge refs --no-json --tree=main`",
              "`bun run beep knowledge refs --tree -5 -- --bogus`",
              "`bun run beep goals doctor --help -h --log-level=info`",
              "`bun run beep`",
              "`bun run beep legacy --whatever -x`",
              "`bun run beep knowledge refs --bogus -q`",
              "`bun run beep knowledge refs --no-tree`",
              "`bun run beep knowledge nope`"
            ),
          },
        });
        const report = yield* scanKnowledgeDoctorTree(tree);
        assert.deepStrictEqual(subjects(report, "unknown-beep-option"), [
          "beep-option:knowledge refs --bogus",
          "beep-option:knowledge refs --no-tree",
          "beep-option:knowledge refs -q",
        ]);
        assert.deepStrictEqual(subjects(report, "unknown-beep-command"), ["beep-command:knowledge nope"]);
        assert.strictEqual(report.uncheckedOptionCount, 2);
        assert.strictEqual(report.spanCounts.verified, 10);
      })
    );

    it.effect(
      "fails every command span when the tree has no command surface",
      Effect.fnUntraced(function* () {
        const tree = makeKnowledgeDoctorMemoryTree({ files: { "AGENTS.md": "`bun run beep goals doctor`" } });
        const report = yield* scanKnowledgeDoctorTree(tree);
        assert.deepStrictEqual(subjects(report, "unknown-beep-command"), ["beep-command:goals"]);
      })
    );

    it.effect(
      "keeps live spans at the scanned tree under document and block markers, and reports each marker",
      Effect.fnUntraced(function* () {
        const historical = yield* memoryTree({ files: { "goals/old.md": "x" }, commit: CITED });
        const tree = yield* memoryTree({
          files: {
            "docs/live.md": doc(
              "---",
              `beep-historical: ${CITED}`,
              "---",
              `<!-- beep:historical commit=${CITED} -->`,
              "`goals/old.md` is gone at HEAD"
            ),
          },
          ancestors: [CITED],
          history: { [CITED]: historical },
        });
        const report = yield* scanKnowledgeDoctorTree(tree);
        assert.deepStrictEqual(A.sort(kinds(report), Str.Order), [
          "broken-tracked-path",
          "historical-marker-on-live-surface",
          "historical-marker-on-live-surface",
        ]);
        assert.isTrue(A.every(report.findings, (row) => row.spanClass === "verified"));
        assert.strictEqual(report.spanCounts["historical-with-commit"], 0);
      })
    );

    it.effect(
      "verifies archival spans at the cited commit, through renames and multi-hop moves",
      Effect.fnUntraced(function* () {
        const historical = yield* memoryTree({
          files: { "goals/first-name.md": "x", "goals/kept.md": "x" },
          commit: CITED,
        });
        const tree = yield* memoryTree({
          files: {
            // first-name.md was renamed twice since the cited commit; kept.md was renamed and edited.
            "goals/third-name.md": "x",
            "goals/kept-renamed.md": "y",
            "goals/demo/history/notes.md": doc(
              `<!-- beep:historical commit=${CITED} -->`,
              "`goals/first-name.md` and `goals/kept.md` and `goals/never-existed.md`"
            ),
            "docs/live.md": "`goals/first-name.md` cited from a live surface",
          },
          ancestors: [CITED],
          history: { [CITED]: historical },
        });
        const report = yield* scanKnowledgeDoctorTree(tree);
        assert.strictEqual(report.spanCounts["historical-with-commit"], 3);
        assert.deepStrictEqual(subjects(report, "historical-claim-unverified"), [
          `historical:${CITED}:repo-path:goals/never-existed.md`,
        ]);
        assert.deepStrictEqual(subjects(report, "broken-tracked-path"), ["repo-path:goals/first-name.md"]);
      })
    );

    it.effect(
      "refuses an unbounded fan-out of distinct historical commits before materialization",
      Effect.fnUntraced(function* () {
        const commits = A.map(["1", "2", "3", "4", "5"], (digit) => Str.repeat(40)(digit));
        const tree = yield* memoryTree({
          files: {
            "goals/demo/research/notes.md": doc(
              ...A.flatMap(commits, (commit) => [`<!-- beep:historical commit=${commit} -->`, "`package.json`"])
            ),
          },
          ancestors: commits,
        });
        const error = yield* Effect.flip(scanKnowledgeDoctorTree(tree));
        assert.include(error.message, "more than four distinct historical commits");
      })
    );

    it.effect(
      "reports a non-ancestor citation and leaves its spans unclassified",
      Effect.fnUntraced(function* () {
        const tree = yield* memoryTree({
          files: {
            "goals/demo/research/notes.md": doc(
              `<!-- beep:historical commit=${FOREIGN} -->`,
              "`goals/anything.md` `bun run beep nope`"
            ),
            "goals/demo/reviews/plain.md": "`goals/uncited.md`",
          },
          ancestors: [CITED],
        });
        const report = yield* scanKnowledgeDoctorTree(tree);
        assert.deepStrictEqual(subjects(report, "historical-commit-not-ancestor"), [`historical-commit:${FOREIGN}`]);
        assert.deepStrictEqual(subjects(report, "unclassified-reference-span"), [
          "command:bun run beep nope",
          "path:goals/anything.md",
          "path:goals/uncited.md",
        ]);
        assert.strictEqual(report.spanCounts.unclassified, 3);
        assert.isTrue(
          A.every(
            A.filter(report.findings, (row) => row.finding.kind === "unclassified-reference-span"),
            (row) => row.finding.severity === "advisory"
          )
        );
      })
    );

    it.effect(
      "counts a beep:generated fence as a generated example and evaluates nothing inside it",
      Effect.fnUntraced(function* () {
        const tree = yield* memoryTree({
          files: {
            "docs/live.md": doc(`${FENCE}text beep:generated=producer://unregistered`, "`goals/missing.md`", FENCE),
          },
        });
        const report = yield* scanKnowledgeDoctorTree(tree);
        assert.strictEqual(report.spanCounts["generated-example"], 1);
        assert.deepStrictEqual(report.findings, []);
      })
    );

    it.effect(
      "resolves an untracked producer-owned path through its producer witness",
      Effect.fnUntraced(function* () {
        const tree = yield* memoryTree({ files: { "AGENTS.md": "`goals/INDEX.md`" } });
        const spans = spansOf("AGENTS.md", "`goals/INDEX.md`");
        const verdicts = yield* knowledgeCounterfactualVerdicts(tree, spans);
        assert.deepStrictEqual(
          A.map(verdicts, (verdict) => [verdict.verdict, verdict.witness]),
          [["failed", ProducerWitness.make({ producerId: "producer://goals/index", targetPath: "goals/INDEX.md" })]]
        );
      })
    );

    it.effect(
      "encodes deterministically and round-trips the report schema",
      Effect.fnUntraced(function* () {
        const tree = yield* memoryTree({
          files: {
            "docs/a.md": "`goals/x.md` `bun run beep knowledge refs --bogus`",
            "goals/demo/history/b.md": "`goals/y.md`",
          },
        });
        const scanKnowledgeDoctorTree1 = yield* scanKnowledgeDoctorTree(tree);
        const first = yield* encodeKnowledgeDoctorReportJson(scanKnowledgeDoctorTree1);
        const scanKnowledgeDoctorTree2 = yield* scanKnowledgeDoctorTree(tree);
        const second = yield* encodeKnowledgeDoctorReportJson(scanKnowledgeDoctorTree2);
        assert.strictEqual(first, second);
        const decoded = yield* decodeKnowledgeDoctorReportJson(first);
        const encodedKnowledgeDoctorReportJson = yield* encodeKnowledgeDoctorReportJson(decoded);
        assert.strictEqual(encodedKnowledgeDoctorReportJson, first);
        // goals/demo tracks a file but no manifest, so the goals doctor's manifest-missing is listed as delegated.
        assert.include(renderKnowledgeDoctorHumanReport(decoded), "blocking findings (3) under 3 root(s):");
      })
    );
  });
});

describe("knowledge doctor counterfactual harness", () => {
  it.layer(testLayer, { timeout: "30 seconds" })((it) => {
    it.effect(
      "every witness of every resolved path and command span is load-bearing",
      Effect.fnUntraced(function* () {
        const text = doc(
          "`goals/sub/README.md` `goals/sub` `./sibling.md` `goals/INDEX.md`",
          "<!-- beep:assert path-exists docs/sibling.md -->",
          "`bun run beep knowledge refs --tree HEAD --json -j --no-verbose`",
          "`bun run beep k refs`",
          "`bun run beep goals doctor --help --log-level=debug`",
          "`bun run beep`"
        );
        const tree = yield* memoryTree({
          files: { "goals/sub/README.md": "x", "docs/sibling.md": "x", "docs/guide.md": text },
        });
        const verdicts = yield* knowledgeCounterfactualVerdicts(tree, spansOf("docs/guide.md", text));
        assert.isTrue(A.isReadonlyArrayNonEmpty(verdicts));
        assert.deepStrictEqual(
          A.filter(verdictNames(verdicts), (name) => !Str.startsWith("failed")(name)),
          []
        );
        assert.strictEqual(A.length(verdicts), 14);
      })
    );

    it.effect(
      "reports a shadowed option alias as rebound rather than failed",
      Effect.fnUntraced(function* () {
        const text = "`bun run beep knowledge refs -v`";
        const tree = yield* memoryTree({ files: { "docs/guide.md": text } });
        const verdicts = yield* knowledgeCounterfactualVerdicts(tree, spansOf("docs/guide.md", text));
        assert.deepStrictEqual(verdictNames(verdicts), [
          "failed bun run beep knowledge refs -v CommandNodeWitness",
          "rebound bun run beep knowledge refs -v CommandNodeWitness",
        ]);
      })
    );

    it.effect(
      "catches a vacuous evaluator that resolves without consulting the tree",
      Effect.fnUntraced(function* () {
        const vacuous: KnowledgeEvaluator = {
          id: "paths",
          forms: ["path"],
          kinds: ["broken-tracked-path"],
          evaluate: () =>
            Effect.succeed(
              EvaluationResolved.make({ witnesses: [TreeEntryWitness.make({ path: "goals/x.md" })], unchecked: [] })
            ),
        };
        const tree = yield* memoryTree({ files: { "goals/x.md": "x" } });
        const verdicts = yield* knowledgeCounterfactualVerdicts(tree, spansOf("docs/guide.md", "`goals/y.md`"), [
          vacuous,
        ]);
        assert.deepStrictEqual(
          A.map(verdicts, (verdict) => verdict.verdict),
          ["vacuous"]
        );
      })
    );

    it.effect(
      "removes exactly the witnessed fact and nothing else",
      Effect.fnUntraced(function* () {
        const tree = yield* memoryTree({ files: { "goals/sub/a.md": "x", "goals/sub/b.md": "x", "goals/c.md": "x" } });
        const hidden = overlayWithout(tree, TreeEntryWitness.make({ path: "goals/sub" }));
        assert.deepStrictEqual(
          A.map(hidden.trackedEntries, (entry) => entry.path),
          ["goals/c.md"]
        );
        const withoutGlobal = overlayWithout(tree, CommandNodeWitness.make({ commandPath: [], option: "help" }));
        assert.strictEqual(A.length(withoutGlobal.globalOptions), A.length(KNOWLEDGE_CLI_GLOBAL_FLAGS) - 1);
        const withoutRoot = overlayWithout(tree, CommandNodeWitness.make({ commandPath: [] }));
        const commandTree3 = yield* withoutRoot.commandTree;
        assertNone(commandTree3);
        const withoutRefs = overlayWithout(tree, CommandNodeWitness.make({ commandPath: ["knowledge", "refs"] }));
        const commandTree4 = yield* withoutRefs.commandTree;
        const resolution = O.map(commandTree4, (root) =>
          KnowledgeCommandSurface.resolveStaticCommand(root, ["knowledge", "refs"])
        );
        assert.deepStrictEqual(O.getOrNull(resolution), ["unknown", ["knowledge", "refs"]]);
      })
    );
  });
});

// The original split-and-join derivation of the directory index, kept as the specification.
const referenceDirectories = (paths: ReadonlyArray<string>): ReadonlyArray<string> =>
  A.dedupe(
    A.flatMap(paths, (repoPath) => {
      const segments = A.dropRight(Str.split("/")(repoPath), 1);
      return A.map(segments, (_, index) => A.join(A.take(segments, index + 1), "/"));
    })
  );

const sortedMembers = (set: HashSet.HashSet<string>): ReadonlyArray<string> => A.sort(A.fromIterable(set), Str.Order);

const TreeSegments = S.NonEmptyArray(S.Literals(["a", "b", "c"]));

describe("knowledge doctor tree entry index", () => {
  it.effect.prop(
    "indexes every path and exactly the directories that contain one",
    { files: S.Array(TreeSegments) },
    ({ files }) =>
      Effect.sync(() => {
        const paths = A.dedupe(A.map(files, (segments) => `${A.join(segments, "/")}.md`));
        const index = makeKnowledgeTreeEntryIndex(
          A.map(paths, (path) => KnowledgeTrackedEntry.make({ path, mode: "100644", objectId: CITED }))
        );
        assert.deepStrictEqual(sortedMembers(index.paths), A.sort(paths, Str.Order));
        assert.deepStrictEqual(sortedMembers(index.directories), A.sort(referenceDirectories(paths), Str.Order));
      }),
    { arbitrary: fcRuns(200) }
  );

  it.effect.prop(
    "an overlay that removes a path keeps the index a rebuild from the kept entries would give",
    { files: S.Array(TreeSegments), removed: TreeSegments, asFile: S.Boolean },
    ({ files, removed, asFile }) =>
      Effect.gen(function* () {
        const tree = yield* memoryTree({
          files: R.fromEntries(A.map(files, (segments) => [`${A.join(segments, "/")}.md`, "x"] as const)),
        });
        const hidden = overlayWithout(
          tree,
          TreeEntryWitness.make({ path: `${A.join(removed, "/")}${asFile ? ".md" : ""}` })
        );
        const rebuilt = makeKnowledgeTreeEntryIndex(hidden.trackedEntries);
        assert.deepStrictEqual(sortedMembers(hidden.entryIndex.paths), sortedMembers(rebuilt.paths));
        assert.deepStrictEqual(sortedMembers(hidden.entryIndex.directories), sortedMembers(rebuilt.directories));
      }),
    { arbitrary: fcRuns(200) }
  );
});

const ROOT_MODULE_PATH = "packages/tooling/tool/cli/src/commands/Root.ts";

class RuntimeCommandFlags extends S.Opaque<RuntimeCommandFlags, { readonly brand: unique symbol }>()(
  S.Struct({
    path: S.String,
    flags: S.Array(S.String),
  }).annotate({ identifier: "RuntimeCommandFlags" })
) {}

const RuntimeCommandFlagsJson = RuntimeCommandFlags.pipe(S.Array, S.fromJsonString);
const SHARED_FLAGS_PATH = "packages/tooling/library/repo-cli-kit/src/cli/Flags.ts";

describe("knowledge static option surface", () => {
  it.layer(testLayer, { timeout: "30 seconds" })((it) => {
    it.effect(
      "derives declared flags through consts, pipes, data-first combinators, factories, records, and shared flags",
      Effect.fnUntraced(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const tempRoot = yield* fs.makeTempDirectoryScoped({ prefix: "knowledge-option-surface-" });
        yield* fs.makeDirectory(path.dirname(path.join(tempRoot, ROOT_MODULE_PATH)), { recursive: true });
        yield* fs.makeDirectory(path.dirname(path.join(tempRoot, SHARED_FLAGS_PATH)), { recursive: true });
        yield* fs.writeFileString(
          path.join(tempRoot, SHARED_FLAGS_PATH),
          doc(
            'import { Flag } from "effect/cli"',
            'export const jsonFlagWith = (description: string) => Flag.Boolean("json").pipe(Flag.withDescription(description))',
            'export const jsonFlag = jsonFlagWith("Emit JSON")',
            ""
          )
        );
        yield* fs.writeFileString(
          path.join(tempRoot, ROOT_MODULE_PATH),
          doc(
            'import { Argument, Command, Flag } from "effect/cli"',
            'import { pipe } from "effect/Function"',
            'import { jsonFlag } from "@beep/repo-cli-kit/cli/Flags"',
            'const treeFlag = Flag.String("tree").pipe(Flag.withAlias("-t"), Flag.withDefault("HEAD"))',
            'const shared = { verbose: Flag.optional(Flag.Boolean("verbose")) }',
            "const json = jsonFlag",
            'const fileArgument = Argument.String("file").pipe(Argument.optional)',
            "const derived = Command.make(",
            '  "derived",',
            "  {",
            "    tree: treeFlag,",
            "    json,",
            "    ...shared,",
            '    nested: { depth: pipe(Flag.Int("depth"), Flag.withAlias("d")) },',
            "    file: fileArgument,",
            "  },",
            "  () => undefined",
            ")",
            'const opaque = Command.make("opaque", { either: Flag.String("a").pipe(Flag.orElse(() => Flag.String("b"))) })',
            'const bare = Command.make("bare")',
            'const invalidAlias = Command.make("invalidAlias", { file: Argument.String("file").pipe(Flag.withAlias("v")) })',
            'export const rootCommand = Command.make("beep-cli").pipe(Command.withSubcommands([derived, opaque, bare, invalidAlias]))',
            ""
          )
        );
        const tree = yield* KnowledgeCommandSurface.buildStaticCommandTree(tempRoot);
        const options = (name: string) =>
          O.getOrNull(
            O.flatMap(
              A.findFirst(tree.children, (child) => child.name === name),
              (child) => O.fromUndefinedOr(child.options)
            )
          );
        assert.deepStrictEqual(
          A.map(options("derived") ?? [], (option) => [option.name, option.aliases, option.negatable]),
          [
            ["tree", ["t"], false],
            ["json", [], true],
            ["verbose", [], true],
            ["depth", ["d"], false],
          ]
        );
        assert.isNull(options("opaque"));
        assert.isNull(options("invalidAlias"));
        assert.deepStrictEqual(KnowledgeCommandSurface.resolveStaticCommand(tree, ["invalidAlias"]), [
          "resolved",
          ["invalidAlias"],
        ]);
        assert.strictEqual(KnowledgeCommandSurface.pruneStaticCommand(tree, []), tree);
        assert.deepStrictEqual(options("bare"), []);
      })
    );

    it.effect(
      "reads the shared flags from a checkout that predates the repo-cli-kit move",
      Effect.fnUntraced(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const tempRoot = yield* fs.makeTempDirectoryScoped({ prefix: "knowledge-option-surface-legacy-" });
        const legacyFlagsPath = "packages/tooling/tool/cli/src/internal/cli/Flags.ts";
        yield* fs.makeDirectory(path.dirname(path.join(tempRoot, ROOT_MODULE_PATH)), { recursive: true });
        yield* fs.makeDirectory(path.dirname(path.join(tempRoot, legacyFlagsPath)), { recursive: true });
        yield* fs.writeFileString(
          path.join(tempRoot, legacyFlagsPath),
          doc('import { Flag } from "effect/cli"', 'export const jsonFlag = Flag.Boolean("json")', "")
        );
        yield* fs.writeFileString(
          path.join(tempRoot, ROOT_MODULE_PATH),
          doc(
            'import { Command } from "effect/cli"',
            'import { jsonFlag } from "../internal/cli/Flags.ts"',
            'const legacy = Command.make("legacy", { json: jsonFlag })',
            'export const rootCommand = Command.make("beep-cli").pipe(Command.withSubcommands([legacy]))',
            ""
          )
        );
        const tree = yield* KnowledgeCommandSurface.buildStaticCommandTree(tempRoot);
        const legacy = A.findFirst(tree.children, (child) => child.name === "legacy");
        assert.deepStrictEqual(
          A.map(
            O.getOrNull(O.flatMap(legacy, (child) => O.fromUndefinedOr(child.options))) ?? [],
            (option) => option.name
          ),
          ["json"]
        );
      })
    );

    it.effect(
      "keeps command names usable while refusing dynamic, recursive, or untrusted flag declarations",
      Effect.fnUntraced(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const tempRoot = yield* fs.makeTempDirectoryScoped({ prefix: "knowledge-opaque-option-surface-" });
        const rootModule = path.join(tempRoot, ROOT_MODULE_PATH);
        yield* fs.makeDirectory(path.dirname(rootModule), { recursive: true });
        const cases = [
          ["dynamicName", "Flag.String(Date.now().toString())"],
          ["missingName", "Flag.String()"],
          ["missingParam", "Flag.optional()"],
          ["emptyPipe", "pipe()"],
          ["dynamicParam", 'true ? Flag.String("left") : Flag.String("right")'],
          ["bareAlternative", 'Flag.String("value").pipe(Flag.orElse)'],
          ["nonCallTransform", 'Flag.String("value").pipe(42)'],
          ["untrustedTransform", 'Flag.String("value").pipe(identity())'],
          ["untrustedConstructor", 'Foreign.String("value")'],
          ["recursiveFactory", "recursive()"],
          ["unboundFactory", "named()"],
          ["recursiveConst", "cycle"],
          ["methodConfig", '{ method() { return Flag.String("value") } }'],
        ];
        yield* fs.writeFileString(
          rootModule,
          doc(
            'import * as Command from "effect/cli/Command"',
            'import * as Flag from "effect/cli/Flag"',
            'import { pipe } from "effect/Function"',
            "const Foreign = { String: (name: string) => Flag.String(name) }",
            "const identity = () => (value: unknown) => value",
            "const recursive = () => recursive()",
            'const named = (name = "default") => Flag.String(name)',
            "const cycle = cycle",
            ...A.map(
              cases,
              ([name, expression]) => `const ${name}Command = Command.make("${name}", { value: ${expression} })`
            ),
            `export const rootCommand = Command.make("beep-cli").pipe(Command.withSubcommands([${A.join(
              A.map(cases, ([name]) => `${name}Command`),
              ", "
            )}]))`,
            ""
          )
        );

        const tree = yield* KnowledgeCommandSurface.buildStaticCommandTree(tempRoot);

        assert.deepStrictEqual(
          A.map(tree.children, (child) => child.name),
          A.map(cases, ([name]) => name)
        );
        for (const child of tree.children) {
          assert.isUndefined(child.options, child.name);
          assert.deepStrictEqual(KnowledgeCommandSurface.resolveStaticCommand(tree, [child.name]), [
            "resolved",
            [child.name],
          ]);
        }
      })
    );
  });
});

const BYTE_FREE_LIVE_FORMS = A.appendAll(KnowledgePathsEvaluator.forms, KnowledgeCommandsEvaluator.forms);

class LiveCheckout extends Context.Service<
  LiveCheckout,
  { readonly head: KnowledgeDoctorTree; readonly repoRoot: string }
>()("@beep/repo-cli/test/knowledge-doctor.test/LiveCheckout") {}

// decision: cli-tests-share-immutable-fixtures
const LiveCheckoutLive = Layer.effect(
  LiveCheckout,
  Effect.gen(function* () {
    const repoRoot = yield* findRepoRoot();
    const head = yield* makeKnowledgeDoctorTreePaths("HEAD", ["AGENTS.md"]);
    return { head, repoRoot };
  })
);

const workingCommandTree = Effect.gen(function* () {
  const { head, repoRoot } = yield* LiveCheckout;
  const git = yield* Git;
  const changes = yield* git.status(repoRoot, { noOptionalLocks: true, noRenames: true, untrackedFiles: "all" });
  const differsFromHead = A.some(changes, (entry) => KnowledgeCommandSurface.isStaticCommandTreeInput(entry.path));
  return differsFromHead
    ? yield* KnowledgeCommandSurface.buildStaticCommandTree(repoRoot)
    : yield* Effect.flatMap(head.commandTree, Effect.fromOption);
});

describe("knowledge doctor on this checkout", () => {
  it.layer(Layer.provideMerge(LiveCheckoutLive, testLayer), { timeout: "90 seconds" })((it) => {
    it.effect(
      "matches the runtime flag declarations of every statically derivable command in this checkout",
      Effect.fnUntraced(function* () {
        const path = yield* Path.Path;
        const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
        const { repoRoot } = yield* LiveCheckout;
        const cliRoot = path.join(repoRoot, "packages/tooling/tool/cli");
        const bun = yield* spawner
          .string(ChildProcess.make("which", ["bun"], { extendEnv: true }))
          .pipe(Effect.map(Str.trim));
        const probe = doc(
          'import { Param, Primitive } from "effect/cli"',
          'import { rootCommand } from "./src/commands/Root.ts"',
          "const rows = []",
          "const walk = (command, path) => {",
          "  const flags = command.config.flags.flatMap((param) => Param.extractSingleParams(param))",
          '    .map((single) => `${single.name}[${[...single.aliases].join(",")}]${Primitive.isBoolean(single.primitiveType) ? "!" : ""}`)',
          "    .sort()",
          '  rows.push({ path: path.join(" "), flags })',
          "  for (const group of command.subcommands) for (const child of group.commands) walk(child, [...path, child.name])",
          "}",
          "walk(rootCommand, [])",
          "process.stdout.write(JSON.stringify(rows))"
        );
        const output = yield* spawner.string(ChildProcess.make(bun, ["-e", probe], { cwd: cliRoot, extendEnv: true }));
        const runtime = yield* S.decodeEffect(RuntimeCommandFlagsJson)(output);
        const runtimeFlags = R.fromEntries(A.map(runtime, (row) => [row.path, row.flags] as const));
        const tree = yield* workingCommandTree;
        let derived = 0;
        let mismatches = A.empty<string>();
        const walk = (node: typeof tree, commandPath: ReadonlyArray<string>): void => {
          const key = A.join(commandPath, " ");
          if (node.options !== undefined) {
            derived += 1;
            const staticFlags = A.sort(
              A.map(
                node.options,
                (option) => `${option.name}[${A.join(option.aliases, ",")}]${option.negatable ? "!" : ""}`
              ),
              Str.Order
            );
            const live = O.getOrElse(R.get(runtimeFlags, key), () => A.empty<string>());
            if (A.join(staticFlags, " ") !== A.join(live, " ")) {
              mismatches = A.append(mismatches, key);
            }
          }
          for (const child of node.children) walk(child, A.append(commandPath, child.name));
        };
        walk(tree, []);
        assert.deepStrictEqual(mismatches, []);
        assert.isAbove(derived, A.length(runtime) - 10);
      }),
      { timeout: 90_000 }
    );

    it.effect(
      "reads HEAD and has no vacuous live witness",
      Effect.fnUntraced(function* () {
        // Only AGENTS.md (plus the command sources the surface is read from) is extracted: writing the
        // whole archive to disk grew with the repository and timed hosted runners out. The sample is
        // therefore limited to the path and command evaluators, which read the entry list and the
        // command surface but no other tracked bytes; symbol, packet-status and skill spans read
        // manifests and source files outside the extraction and are covered by the fixture tests.
        const { head: tree } = yield* LiveCheckout;
        assert.isAbove(A.length(tree.trackedEntries), 0);
        const sample = yield* Effect.forEach(
          A.take(
            A.filter(tree.trackedEntries, (entry) => entry.path === "AGENTS.md"),
            1
          ),
          (entry) =>
            tree.readBytes(entry.path).pipe(
              Effect.flatMap((bytes) => decodeKnowledgeUtf8(bytes, "AGENTS.md is not UTF-8")),
              Effect.map((text) => spansOf(entry.path, text))
            ),
          { concurrency: 1 }
        );
        const verdicts = yield* knowledgeCounterfactualVerdicts(
          tree,
          A.take(
            A.filter(A.flatten(sample), (span) => A.contains(BYTE_FREE_LIVE_FORMS, span.form)),
            50
          ),
          KNOWLEDGE_DOCTOR_EVALUATORS
        );
        assert.strictEqual(A.length(A.dedupe(A.map(verdicts, (verdict) => verdict.evaluator))), 2);
        assert.deepStrictEqual(
          A.filter(verdicts, (verdict) => verdict.verdict === "vacuous"),
          []
        );
      }),
      { timeout: 90_000 }
    );
  });
});

describe("knowledge doctor command boundary", () => {
  it.layer(testLayer, { timeout: "30 seconds" })((it) => {
    it.effect(
      "refuses the unavailable gating form and emits human and JSON reports without gating findings",
      Effect.fnUntraced(
        function* () {
          // The doctor resolves the repository from the working directory, so the
          // fixture still changes it; every write and git call below names that
          // directory explicitly, because under a shared worker another file's
          // chdir can land between two relative operations (git exit 128).
          const root = yield* temporaryWorkingDirectory;
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
          const rootModule = "packages/tooling/tool/cli/src/commands/Root.ts";
          yield* fs.makeDirectory(path.join(root, "packages/tooling/tool/cli/src/commands"), { recursive: true });
          yield* fs.writeFileString(
            path.join(root, rootModule),
            doc(
              'import { Command, Flag } from "effect/cli"',
              'const doctor = Command.make("doctor", { report: Flag.Boolean("report"), tree: Flag.String("tree"), json: Flag.Boolean("json") })',
              'const knowledge = Command.make("knowledge").pipe(Command.withSubcommands([doctor]))',
              'export const rootCommand = Command.make("beep-cli").pipe(Command.withSubcommands([knowledge]))'
            )
          );
          yield* fs.writeFileString(
            path.join(root, "AGENTS.md"),
            `Read \`${rootModule}\` or run \`bun run beep knowledge doctor --report\`. Missing: \`goals/missing.md\`.\n`
          );
          yield* fs.makeDirectory(path.join(root, "goals/demo/reviews"), { recursive: true });
          yield* fs.writeFileString(
            path.join(root, "goals/demo/reviews/plain.md"),
            "Old `goals/archived.md` reference.\n"
          );
          for (const args of [
            ["init", "--initial-branch=main"],
            ["add", "."],
            ["-c", "user.name=Fixture", "-c", "user.email=fixture@example.test", "commit", "-m", "fixture"],
          ]) {
            const code = yield* spawner.exitCode(ChildProcess.make("git", args, { cwd: root, extendEnv: true }));
            assert.strictEqual(code, 0);
          }
          const run = Command.runWith(knowledgeDoctorCommand, { version: "0.0.0" });
          const refused = yield* Effect.exit(run([]));
          refused.pipe(Exit.isFailure, assertTrue);
          yield* run(["--report", "--tree", "HEAD"]);
          const human = yield* TestConsole.logLines.pipe(Effect.flatMap(decodeConsoleLines));
          assert.isTrue(A.some(human, (line) => Str.includes("knowledge doctor --report @ HEAD")(line)));
          yield* run(["--report", "--tree", "HEAD", "--json"]);
          const lines = yield* TestConsole.logLines.pipe(Effect.flatMap(decodeConsoleLines));
          const report = yield* A.last(lines).pipe(O.getOrThrow, decodeKnowledgeDoctorReportJson);
          assert.strictEqual(report.mode, "report");
          assert.isAbove(report.spanCounts.verified, 0);
          assert.isTrue(A.some(report.findings, (row) => row.finding.severity === "blocking"));
          assert.isTrue(A.some(report.findings, (row) => row.finding.severity === "advisory"));
        },
        Effect.provideServiceEffect(Console.Console, TestConsole.make)
      )
    );
  });
});

describe("knowledge doctor branch-name spans", () => {
  it.effect("reads a span the prose introduces as a branch as a ref, not a path", () =>
    Effect.sync(() => {
      const spans = spansOf(
        "goals/demo/ops/RUNBOOK.md",
        doc("Work on branch `goals/demo-lane`, then read `goals/INDEX.md`.", "Branches `docs/old` are gone.")
      );
      assert.deepStrictEqual(
        A.map(spans, (span) => span.raw),
        ["goals/INDEX.md"]
      );
    })
  );
});

// goals/prunable-product-leaves, seam 1b: a missing path the tree's checkout pruned or owns is
// skipped and counted, and so is a delegated goals-doctor finding of a packet it owns. Every other
// missing path still fails: undeclared, kept, inside a present subject, or a product leaf under keep.
describe("knowledge doctor in a trimmed checkout", () => {
  const ROOT_MANIFEST = '{ "name": "@beep/root", "private": true, "workspaces": ["packages/*"] }';
  const DRIFTED_MANIFEST =
    '{ "schemaVersion": "initiative-manifest/v2", "initiative": { "id": "replaced", "status": "active" }, "lifecycle": "paused", "completionGate": { "operator": "yeet", "requiresPullRequest": true, "requiresMergeable": true, "statement": "Ship via yeet.", "grandfathered": false } }';
  const DECLARATION = "standards/checkout-prune.jsonc";
  // A product-leaf packet, read from the declaration so no test source names a real packet path.
  const keptProductPacket = O.getOrThrow(A.get(productLeaves.packets, 1));

  it.layer(testLayer, { timeout: "30 seconds" })((it) => {
    it.effect(
      "skips missing paths into pruned subjects and counts them, and fails every other missing path",
      Effect.fnUntraced(function* () {
        const tree = yield* memoryTree({
          files: {
            "package.json": ROOT_MANIFEST,
            "packages/kept/package.json": '{ "name": "@beep/kept" }',
            [DECLARATION]: `{ "version": 1, "prune": [{ "path": "docs/legal", "why": "not shipped" }], "keep": [{ "path": "docs/legal/README.md", "why": "kept docs link to it" }, { "path": "${keptProductPacket}", "why": "this checkout keeps the packet" }] }`,
            "docs/guide.md": doc(
              "`packages/drivers/box/README.md`",
              "`docs/legal/guide.md`",
              "`docs/missing.md`",
              "`docs/legal/README.md`",
              `\`${keptProductPacket}/README.md\``,
              "`packages/kept/MISSING.md`"
            ),
          },
        });
        const report = yield* scanKnowledgeDoctorTree(tree);
        assert.deepStrictEqual(subjects(report, "broken-tracked-path"), [
          "repo-path:docs/legal/README.md",
          "repo-path:docs/missing.md",
          `repo-path:${keptProductPacket}/README.md`,
          "repo-path:packages/kept/MISSING.md",
        ]);
        assert.strictEqual(report.skippedPrunedCount, 2);
        assert.include(renderKnowledgeDoctorHumanReport(report), "skipped as pruned from this checkout: 2");
      })
    );

    it.effect(
      "skips an owned packet's delegated findings and missing paths, and checks them without the owned entry",
      Effect.fnUntraced(function* () {
        const files = {
          "package.json": ROOT_MANIFEST,
          "goals/replaced/ops/manifest.json": DRIFTED_MANIFEST,
          "goals/replaced/README.md": "# replaced\n\n## Status\n\nLifecycle: `active`\n",
          "docs/guide.md": doc("`goals/replaced/MISSING.md`"),
        };
        const strictTree = yield* memoryTree({ files });
        const strict = yield* scanKnowledgeDoctorTree(strictTree);
        assert.deepStrictEqual(subjects(strict, "broken-tracked-path"), ["repo-path:goals/replaced/MISSING.md"]);
        assert.isTrue(A.some(strict.findings, (row) => row.origin === "delegated"));
        assert.strictEqual(strict.skippedPrunedCount, undefined);

        const ownedTree = yield* memoryTree({
          files: {
            ...files,
            [DECLARATION]:
              '{ "version": 1, "owned": [{ "path": "goals/replaced", "why": "this checkout replaced it" }] }',
          },
        });
        const owned = yield* scanKnowledgeDoctorTree(ownedTree);
        assert.deepStrictEqual(subjects(owned, "broken-tracked-path"), []);
        assert.isFalse(A.some(owned.findings, (row) => row.origin === "delegated"));
        assert.isAbove(owned.skippedPrunedCount ?? 0, 1);
      })
    );

    it.effect(
      "fails closed on an invalid declaration, or one whose prune entries name tracked paths",
      Effect.fnUntraced(function* () {
        for (const declaration of [
          '{ "version": 1, "prunes": [] }',
          '{ "version": 1, "prune": [{ "path": "docs", "why": "a tracked file remains" }] }',
        ]) {
          const tree = yield* memoryTree({
            files: { "package.json": ROOT_MANIFEST, [DECLARATION]: declaration, "docs/guide.md": "`docs/missing.md`" },
          });
          const error = yield* Effect.flip(scanKnowledgeDoctorTree(tree));
          assert.strictEqual(error._tag, "KnowledgeOperationalError", declaration);
        }
      })
    );
  });
});
