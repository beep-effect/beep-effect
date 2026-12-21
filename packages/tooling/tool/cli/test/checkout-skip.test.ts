import { CheckoutPruneDeclaration } from "@beep/repo-cli-kit/CheckoutPrune";
import * as S from "effect/Schema";
// The shared skip step of every tolerant fixture surface (goals/prunable-product-leaves, seam 1):
// it skips, naming each pruned subject, only when the checkout pruned a declared product leaf, and
// is a no-op otherwise, including for a missing name nobody declared prunable. A recording context
// stands in for Vitest's, so every path is observed.

import {
  CheckoutInventory,
  loadCheckoutInventory,
  PrunableLeaves,
  packetRootsOf,
  packetSubjectOf,
  workspaceSubject,
} from "@beep/repo-cli-kit/CheckoutSubject";
import { it } from "@beep/test-runner";
import { describe, expect } from "@effect/vitest";
import { assertExitFailure } from "@effect/vitest/utils";
import * as A from "effect/Array";
import * as Cause from "effect/Cause";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as HashMap from "effect/HashMap";
import * as O from "effect/Option";
import * as Path from "effect/Path";
import { skipWhenCheckoutPathsPruned, skipWhenCheckoutPruned, skipWhenPruned } from "./support/CheckoutSkip.ts";
import { NodeTestLayer } from "./support/CommandTest.ts";

const inventory = CheckoutInventory.make({
  packets: packetRootsOf(["goals/kept/README.md"]),
  workspaces: HashMap.make(["@beep/kept", "packages/kept"]),
  prunedPackets: packetRootsOf(["goals/leaf/README.md"]),
  prunedWorkspaces: HashMap.make(["@beep/leaf", "packages/leaf"]),
});

// Records each skip note instead of throwing, as Vitest's skip would.
const recordingContext = () => {
  const notes: Array<string> = [];
  const skip = (note?: string): void => {
    notes.push(note ?? "");
  };
  return { notes, skip };
};

describe("checkout skip", () => {
  it("does not skip when the checkout holds every subject", () => {
    const ctx = recordingContext();
    skipWhenCheckoutPruned(ctx, inventory, [
      workspaceSubject("@beep/kept"),
      ...A.fromOption(packetSubjectOf("goals/kept/research/x.json")),
    ]);
    skipWhenPruned(ctx, []);
    expect(ctx.notes).toEqual([]);
  });

  it("does not skip for a missing subject nobody declared prunable", () => {
    const ctx = recordingContext();
    skipWhenCheckoutPruned(ctx, inventory, [
      workspaceSubject("@beep/typo"),
      ...A.fromOption(packetSubjectOf("goals/typo/research/x.json")),
    ]);
    expect(ctx.notes).toEqual([]);
  });

  it("skips once, naming every pruned packet and workspace", () => {
    const ctx = recordingContext();
    skipWhenCheckoutPruned(ctx, inventory, [
      workspaceSubject("@beep/kept"),
      workspaceSubject("@beep/leaf"),
      workspaceSubject("@beep/typo"),
      ...A.fromOption(packetSubjectOf("goals/leaf/research/x.json")),
    ]);
    expect(ctx.notes).toEqual(["pruned from this checkout: workspace @beep/leaf, packet goals/leaf"]);
  });

  it("takes the context last in a pipeline", () => {
    const ctx = recordingContext();
    skipWhenCheckoutPruned(inventory, [workspaceSubject("@beep/leaf")])(ctx);
    expect(ctx.notes).toEqual(["pruned from this checkout: workspace @beep/leaf"]);
  });
});

const encodeReaderJson = S.encodeEffect(S.fromJsonString(S.Unknown));

const readerFixtures: ReadonlyArray<readonly [string, string, string, O.Option<string>]> = [
  ["skills-relock", "renovate.json", "renovate.json", O.none()],
  [
    "ci-runner-security policy",
    "packages/tooling/infra/turbo-cache/r2-pilot/policy-build-tools.txt",
    "packages/tooling/infra/turbo-cache",
    O.some("@beep/infra-turbo-cache"),
  ],
  ["ci-runner-security burst", "goals/speed-loop/ops/runner-burst/README.md", "goals/speed-loop", O.none()],
  [
    "goals-bootstrap-plan",
    "goals/knowledge-surface-automation/ops/manifest.json",
    "goals/knowledge-surface-automation",
    O.none(),
  ],
  [
    "goals-graph",
    "goals/knowledge-surface-automation/ops/manifest.json",
    "goals/knowledge-surface-automation",
    O.none(),
  ],
];
const readerCases = [
  { name: "absent declared", present: false, prune: true, owned: false, keep: false, skips: true },
  { name: "absent undeclared", present: false, prune: false, owned: false, keep: false, skips: false },
  { name: "live owned replacement", present: true, prune: false, owned: true, keep: false, skips: true },
  { name: "live stale upstream", present: true, prune: false, owned: false, keep: false, skips: false },
  { name: "live owned keep carve-out", present: true, prune: false, owned: true, keep: true, skips: false },
  { name: "absent declared keep carve-out", present: false, prune: true, owned: false, keep: true, skips: false },
];

it.layer(NodeTestLayer, { concurrent: false, timeout: "30 seconds" })(
  "checkout file reader declaration contract",
  (it) => {
    for (const [surface, file, subject, packageName] of readerFixtures) {
      for (const scenario of readerCases) {
        it.effect(
          `${surface}: ${scenario.name} ${scenario.skips ? "reports a skip" : "fails the original reader"}`,
          () =>
            Effect.gen(function* () {
              const fs = yield* FileSystem.FileSystem;
              const path = yield* Path.Path;
              const root = yield* fs.makeTempDirectoryScoped();
              const write = Effect.fnUntraced(function* (relative: string, content: string) {
                const target = path.join(root, relative);
                yield* fs.makeDirectory(path.dirname(target), { recursive: true });
                yield* fs.writeFileString(target, content);
              });
              const entry = {
                path: subject,
                why: "Test checkout declaration",
                packageName: O.getOrUndefined(packageName),
              };
              if (O.isSome(packageName)) {
                const rootManifest = yield* encodeReaderJson({
                  name: "test-root",
                  workspaces: ["packages/tooling/infra/*"],
                });
                yield* write("package.json", rootManifest);
                if (scenario.present) {
                  const workspaceManifest = yield* encodeReaderJson({ name: packageName.value });
                  yield* write(`${subject}/package.json`, workspaceManifest);
                }
              }
              const declarationText = yield* encodeReaderJson({
                version: 1,
                prune: scenario.prune ? [entry] : [],
                owned: scenario.owned ? [entry] : [],
                keep: scenario.keep ? [{ path: file, why: "Keep the original assertion" }] : [],
              });
              yield* write("standards/checkout-prune.jsonc", declarationText);
              if (scenario.present) yield* write(file, "replacement with stale upstream content");
              const inventory = yield* loadCheckoutInventory(
                root,
                PrunableLeaves.make({ workspaces: [], packets: [] })
              );
              const ctx = recordingContext();
              skipWhenCheckoutPathsPruned(ctx, inventory, [file]);
              expect(ctx.notes.length).toBe(scenario.skips ? 1 : 0);
              if (scenario.skips) {
                expect(A.getUnsafe(ctx.notes, 0)).toContain(O.getOrElse(packageName, () => subject));
              } else {
                const checked = yield* Effect.exit(
                  Effect.gen(function* () {
                    const content = yield* fs.readFileString(path.join(root, file));
                    yield* Effect.fail("stale upstream fixture").pipe(
                      Effect.when(Effect.succeed(content !== "upstream fixture"))
                    );
                  }).pipe(Effect.mapError(() => "stale upstream fixture"))
                );
                assertExitFailure(checked, Cause.fail("stale upstream fixture"));
              }
            })
        );
      }
    }

    it.effect("a missing product packet under keep reaches the file read", () =>
      Effect.gen(function* () {
        const ctx = recordingContext();
        const declaration = yield* S.decodeEffect(CheckoutPruneDeclaration)({
          version: 1,
          prune: [],
          owned: [],
          keep: [{ path: "goals/leaf", why: "Protect the product packet" }],
        });
        const strict = CheckoutInventory.make({ ...inventory, declaration });
        skipWhenCheckoutPathsPruned(ctx, strict, ["goals/leaf/README.md"]);
        expect(ctx.notes).toEqual([]);
      })
    );

    it.effect("a kept burst file keeps the multi-file reader strict in either input order", () =>
      Effect.gen(function* () {
        const readme = "goals/speed-loop/ops/runner-burst/README.md";
        const script = "goals/speed-loop/ops/runner-burst/teardown-burst-runners.sh";
        const declaration = yield* S.decodeEffect(CheckoutPruneDeclaration)({
          version: 1,
          owned: [{ path: "goals/speed-loop", why: "Replaced upstream packet" }],
          keep: [{ path: readme, why: "Keep the retirement assertion" }],
        });
        const checkout = CheckoutInventory.make({ ...inventory, declaration });
        const ctx = recordingContext();
        skipWhenCheckoutPathsPruned(ctx, checkout, [readme, script]);
        skipWhenCheckoutPathsPruned(checkout, [script, readme])(ctx);
        expect(ctx.notes).toEqual([]);
      })
    );
  }
);
