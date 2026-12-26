import { fcRuns } from "@beep/fc-runs";
import {
  decideHeavyAdmission,
  HEAVY_DOCGEN_RELEVANT_SOURCE,
  HeavyAdmission,
  HeavyAdmissionEvent,
  heavyDocsOnlyPattern,
  isHeavyDocsOnlyPath,
} from "@beep/repo-cli/commands/Ci";
import { describe, expect, it } from "@effect/vitest";
import * as Arbitrary from "effect/Arbitrary";
import * as A from "effect/Array";

const code = ["packages/a/src/index.ts"];
const docs = ["docs/runbooks/ci.md", "goals/x/PLAN.md"];
const event = (values: Partial<HeavyAdmissionEvent> = {}) =>
  HeavyAdmissionEvent.make({ changedPaths: code, ...values });

describe("the heavy lanes of a pull request", () => {
  it.each<{
    readonly fork: boolean;
    readonly draft: boolean;
    readonly changedPaths: ReadonlyArray<string>;
    readonly verdict: HeavyAdmission["verdict"];
  }>([
    { fork: false, draft: false, changedPaths: code, verdict: "run" },
    { fork: false, draft: false, changedPaths: docs, verdict: "skip-satisfied" },
    { fork: false, draft: true, changedPaths: code, verdict: "hold" },
    { fork: false, draft: true, changedPaths: docs, verdict: "hold" },
    { fork: true, draft: false, changedPaths: code, verdict: "hold" },
    { fork: true, draft: false, changedPaths: docs, verdict: "hold" },
    { fork: true, draft: true, changedPaths: code, verdict: "hold" },
    { fork: false, draft: false, changedPaths: [], verdict: "run" },
    { fork: false, draft: false, changedPaths: [...docs, ...code], verdict: "run" },
  ])("fork $fork, draft $draft, paths $changedPaths: $verdict", ({ fork, draft, changedPaths, verdict }) => {
    expect(decideHeavyAdmission(event({ fork, draft, changedPaths }))).toEqual(
      HeavyAdmission.make({ verdict, docsOnly: changedPaths === docs })
    );
  });

  it.prop(
    "run only for a ready pull request of this repository that changes more than documentation",
    { event: Arbitrary.schema(HeavyAdmissionEvent) },
    ({ event }) => {
      const decided = decideHeavyAdmission(event);
      const held = event.draft || event.fork;
      expect(decided.docsOnly).toBe(
        A.isReadonlyArrayNonEmpty(event.changedPaths) && A.every(event.changedPaths, isHeavyDocsOnlyPath)
      );
      expect(decided.verdict === "hold").toBe(held);
      expect(decided.verdict === "skip-satisfied").toBe(!held && decided.docsOnly);
    },
    { arbitrary: fcRuns(60) }
  );

  it("run Docgen only for a path that carries or configures documentation", () => {
    const relevant = new RegExp(HEAVY_DOCGEN_RELEVANT_SOURCE, "u");
    const rows: ReadonlyArray<readonly [string, boolean]> = [
      ["apps/web/src/a.ts", true],
      ["packages/drivers/r2-pilot/adapter.sh", true],
      ["packages/x/docgen.json", true],
      ["docgen.json", false],
      ["scripts/a.mts", true],
      ["README.md", true],
      [".github/workflows/heavy.yml", false],
      ["standards/branch-protection-contexts.json", false],
    ];
    for (const [path, expected] of rows) {
      expect(relevant.test(path), path).toBe(expected);
    }
  });

  it("classifies the complete PR 2750 packet diff as docs-only but retains mixed-code work", () => {
    const changedPaths = [
      "explorations/research-library-ontology/BRIEF.md",
      "explorations/research-library-ontology/CAPTURE.md",
      "explorations/research-library-ontology/DECISIONS.md",
      "explorations/research-library-ontology/MAP.md",
      "explorations/research-library-ontology/README.md",
      "explorations/research-library-ontology/RESEARCH.md",
      "explorations/research-library-ontology/assets/.gitkeep",
      "explorations/research-library-ontology/ops/manifest.json",
      "explorations/research-library-ontology/research/SOURCES.md",
      "goals/research-intake-2026-11/GOAL.md",
      "goals/research-intake-2026-11/PLAN.md",
      "goals/research-intake-2026-11/README.md",
      "goals/research-intake-2026-11/SPEC.md",
      "goals/research-intake-2026-11/decisions/2026-11-06-box-ip-law-ontology-research-gets-its-own-intake-with-t1-triage-only.md",
      "goals/research-intake-2026-11/decisions/2026-11-06-box-is-the-authoritative-nightly-series-near-duplicates-are-versions-of-one-identity.md",
      "goals/research-intake-2026-11/decisions/2026-11-06-mining-tiers-and-pools.md",
      "goals/research-intake-2026-11/decisions/2026-11-06-the-private-dm-archive-enters-the-library-under-a-private-access-class.md",
      "goals/research-intake-2026-11/history/.gitkeep",
      "goals/research-intake-2026-11/history/reflections/.gitkeep",
      "goals/research-intake-2026-11/ops/manifest.json",
      "goals/research-intake-2026-11/research/.gitkeep",
      "goals/research-intake-2026-11/research/SOURCES.md",
      "goals/research-library-ontology-core/GOAL.md",
      "goals/research-library-ontology-core/PLAN.md",
      "goals/research-library-ontology-core/README.md",
      "goals/research-library-ontology-core/SPEC.md",
      "goals/research-library-ontology-core/decisions/2026-11-06-dispositions-are-capture-phases-and-hop-depth-is-an-edge-property.md",
      "goals/research-library-ontology-core/decisions/2026-11-06-effect-s-class-is-the-ontology-source-turtle-and-shacl-are-generated.md",
      "goals/research-library-ontology-core/decisions/2026-11-06-library-models-stay-in-tooling-epistemic-promotion-is-gated.md",
      "goals/research-library-ontology-core/history/.gitkeep",
      "goals/research-library-ontology-core/history/reflections/.gitkeep",
      "goals/research-library-ontology-core/ops/manifest.json",
      "goals/research-library-ontology-core/research/.gitkeep",
      "goals/research-library-ontology-core/research/SOURCES.md",
      "goals/research-library-routes/GOAL.md",
      "goals/research-library-routes/PLAN.md",
      "goals/research-library-routes/README.md",
      "goals/research-library-routes/SPEC.md",
      "goals/research-library-routes/decisions/2026-11-06-hop-2-admission-is-a-routed-finding-gate-with-domain-caps.md",
      "goals/research-library-routes/decisions/2026-11-06-vidbee-and-alphaxiv-are-import-result-methods-box-is-a-native-route-on-beep-box.md",
      "goals/research-library-routes/decisions/2026-11-06-web-acquisition-runs-through-a-new-beep-firecrawl-driver.md",
      "goals/research-library-routes/history/.gitkeep",
      "goals/research-library-routes/history/reflections/.gitkeep",
      "goals/research-library-routes/ops/manifest.json",
      "goals/research-library-routes/research/.gitkeep",
      "goals/research-library-routes/research/SOURCES.md",
    ];
    expect(decideHeavyAdmission(event({ changedPaths }))).toMatchObject({ docsOnly: true, verdict: "skip-satisfied" });
    for (const executable of ["packages/a/src/index.ts"]) {
      expect(decideHeavyAdmission(event({ changedPaths: [...changedPaths, executable] })).docsOnly).toBe(false);
    }
  });

  it("routes the complete PR 2993 goal packet without product verification", () => {
    const changedPaths = [
      "docs/ROADMAP.md",
      "goals/attributed-multi-claim-span/README.md",
      "goals/attributed-multi-claim-span/ops/manifest.json",
      "goals/text-knowledge-stack-rebuild/GOAL.md",
      "goals/text-knowledge-stack-rebuild/PLAN.md",
      "goals/text-knowledge-stack-rebuild/README.md",
      "goals/text-knowledge-stack-rebuild/SPEC.md",
      "goals/text-knowledge-stack-rebuild/decisions/2026-11-08-program-shape-one-packet-design-first-layers-bottom-up-folds-by-census.md",
      "goals/text-knowledge-stack-rebuild/decisions/2026-11-09-breaking-changes-accepted-the-best-core-outranks-compatibility.md",
      "goals/text-knowledge-stack-rebuild/decisions/2026-11-09-open-questions-1-5-resolved-toward-the-clean-core-p0-confirms-or-reverses.md",
      "goals/text-knowledge-stack-rebuild/history/.gitkeep",
      "goals/text-knowledge-stack-rebuild/history/reflections/.gitkeep",
      "goals/text-knowledge-stack-rebuild/ops/manifest.json",
      "goals/text-knowledge-stack-rebuild/research/.gitkeep",
      "goals/text-knowledge-stack-rebuild/research/2026-11-08-critic-1-theory.md",
      "goals/text-knowledge-stack-rebuild/research/2026-11-08-critic-2-doctrine.md",
      "goals/text-knowledge-stack-rebuild/research/2026-11-08-critic-3-product.md",
      "goals/text-knowledge-stack-rebuild/research/2026-11-08-reader-a-law-practice.md",
      "goals/text-knowledge-stack-rebuild/research/2026-11-08-reader-b-modeling-audit.md",
      "goals/text-knowledge-stack-rebuild/research/2026-11-08-reader-c-agent-surfaces.md",
      "goals/text-knowledge-stack-rebuild/research/2026-11-08-reader-d-standards-vision.md",
      "goals/text-knowledge-stack-rebuild/research/2026-11-08-rebuild-report.md",
      "goals/text-knowledge-stack-rebuild/research/OPPORTUNITIES.md",
      "goals/text-knowledge-stack-rebuild/research/SOURCES.md",
      "goals/text-knowledge-stack-rebuild/research/figures/anchored-annotation.dot",
      "goals/text-knowledge-stack-rebuild/research/figures/anchored-annotation.svg",
      "goals/text-knowledge-stack-rebuild/research/figures/boundary-worlds.dot",
      "goals/text-knowledge-stack-rebuild/research/figures/boundary-worlds.svg",
      "goals/text-knowledge-stack-rebuild/research/figures/stack-layers.dot",
      "goals/text-knowledge-stack-rebuild/research/figures/stack-layers.svg",
      "goals/text-knowledge-stack-rebuild/research/law-test-plan.md",
    ];
    expect(decideHeavyAdmission(event({ changedPaths }))).toMatchObject({
      docsOnly: true,
      verdict: "skip-satisfied",
    });
    for (const input of [
      "packages/a/src/index.ts",
      ".github/workflows/check.yml",
      "standards/fallow.boundaries.generated.jsonc",
    ]) {
      expect(decideHeavyAdmission(event({ changedPaths: [...changedPaths, input] })).docsOnly).toBe(false);
    }
  });

  it("classifies docs-only paths by the widened goals_document_pattern", () => {
    const rows: ReadonlyArray<readonly [string, boolean]> = [
      ["goals/INDEX.md", true],
      ["goals/README.md", true],
      ["goals/loose.baseline.jsonc", false],
      ["goals/time-to-certainty/GOAL.md", true],
      ["goals/time-to-certainty/PLAN.md", true],
      ["goals/time-to-certainty/README.md", true],
      ["goals/time-to-certainty/SPEC.md", true],
      ["goals/time-to-certainty/DECISIONS.md", true],
      ["goals/time-to-certainty/ops/manifest.json", true],
      ["goals/time-to-certainty/research/b8-brief.md", true],
      ["goals/x/history/.gitkeep", true],
      ["goals/x/history/reflections/.gitkeep", true],
      ["goals/x/research/.gitkeep", true],
      ["goals/x/ops/.gitkeep", true],
      ["goals/x/scripts/.gitkeep", true],
      ["goals/x/research/.gitkeep.sh", true],
      ["goals/x/research/figures/diagram.dot", true],
      ["goals/x/research/figures/diagram.svg", true],
      ["goals/x/decisions/assets/diagram.png", true],
      ["goals/x/designs/diagram.mermaid", true],
      ["goals/x/research/reference.pdf", true],
      ["goals/x/research/diagram.svg.ts", false],
      ["explorations/x/assets/build.mjs", false],
      ["explorations/x/probe.cts", false],
      ["goals/x/package.json", false],
      ["docs/examples/bun.lock", false],
      ["explorations/x/requirements.txt", false],
      ["goals/x/research/.gitignore", false],
      ["explorations/x/docgen.json", false],
      ["goals/x/biome.jsonc", false],
      ["goals/x/research/verify.sh", true],
      ["goals/x/research/tool.py", true],
      ["goals/x/research/tool", true],
      ["goals/x/research/figures/tsconfig.json", false],
      ["goals/x/research/fixtures/input.svg", true],
      ["goals/x/scripts/input.svg", true],
      ["goals/x/ops/input.svg", true],
      ["goals/x/research/fixture.json", true],
      ["goals/x/scripts/run.sh", true],
      ["goals/x/ops/fixtures.json", true],
      ["goals/x/ops/manifest.json.bak", true],
      ["goals/x/ops/check.ts", false],
      ["goals/x/ops/codemod/rewrite.ts", false],
      ["goals/x/ops/check.tsx", false],
      ["docs/runbooks/ci-runner-reliability.md", true],
      ["docs/assets/diagram.svg", true],
      ["explorations/INBOX.md", true],
      ["explorations/merge-queue/capture.json", true],
      ["explorations/x/claims.jsonl", true],
      ["packages/a/README.md", false],
      ["packages/a/src/index.ts", false],
      ["packages/a/src/index.md.ts", false],
      ["README.md", true],
      ["standards/ARCHITECTURE.md", true],
      ["standards/architecture/DECISIONS.md", true],
      ["standards/fallow.boundaries.generated.jsonc", false],
      ["standards/fallow.boundaries.generated.json", false],
      [".github/workflows/check.yml", false],
      ["scripts/cloud/bootstrap.sh", false],
      ["mydocs/file.ts", false],
    ];
    for (const [path, expected] of rows) {
      expect(isHeavyDocsOnlyPath(path), path).toBe(expected);
      expect(heavyDocsOnlyPattern.test(path), path).toBe(expected);
    }
    expect(heavyDocsOnlyPattern.global).toBe(false);
  });
});
