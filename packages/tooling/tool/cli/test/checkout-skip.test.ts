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
import { assertExitFailure, assertExitSuccess } from "@effect/vitest/utils";
import * as A from "effect/Array";
import * as Cause from "effect/Cause";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as HashMap from "effect/HashMap";
import * as O from "effect/Option";
import * as Order from "effect/Order";
import * as Path from "effect/Path";
import {
  skipWhenCheckoutDirectoryPruned,
  skipWhenCheckoutPathsPruned,
  skipWhenCheckoutPruned,
  skipWhenPruned,
} from "./support/CheckoutSkip.ts";
import { NodeTestLayer, writeProjectFile } from "./support/CommandTest.ts";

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

const makeFixtureWriter = Effect.fnUntraced(function* (root: string) {
  const path = yield* Path.Path;
  return (relative: string, content: string) => writeProjectFile(path.join(root, relative), content);
});

const prepareReaderWorkspace = Effect.fnUntraced(function* (
  write: typeof writeProjectFile,
  subject: string,
  packageName: O.Option<string>,
  present: boolean
) {
  if (O.isNone(packageName)) return;
  const rootManifest = yield* encodeReaderJson({ name: "test-root", workspaces: ["packages/tooling/infra/*"] });
  yield* write("package.json", rootManifest);
  if (present) {
    const workspaceManifest = yield* encodeReaderJson({ name: packageName.value });
    yield* write(`${subject}/package.json`, workspaceManifest);
  }
});

const encodeBurstDeclaration = (packet: string, scenario: { readonly mode: string; readonly keep: string }) => {
  const entry = { path: packet, why: "Directory guard regression" };
  return encodeReaderJson({
    version: 1,
    prune: scenario.mode === "prune" ? [entry] : [],
    owned: scenario.mode === "owned" ? [entry] : [],
    keep: scenario.keep === "" ? [] : [{ path: scenario.keep, why: "Keep the upstream directory assertion" }],
  });
};

const writeBurstContents = Effect.fnUntraced(function* (
  write: typeof writeProjectFile,
  directory: string,
  scenario: {
    readonly replacementFile: boolean;
    readonly present: boolean;
    readonly missingReadme: boolean;
    readonly extra: string;
  }
) {
  if (scenario.replacementFile) {
    yield* write(directory, "Checkout-owned file replacement");
    return;
  }
  if (!scenario.present) return;
  if (!scenario.missingReadme)
    yield* write(
      `${directory}/README.md`,
      "The manual launch path was retired; there is no break-glass launch exception"
    );
  yield* write(`${directory}/teardown-burst-runners.sh`, "teardown");
  if (scenario.extra !== "") yield* write(`${directory}/${scenario.extra}`, "retained launcher");
});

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
              const write = yield* makeFixtureWriter(root);
              const entry = {
                path: subject,
                why: "Test checkout declaration",
                packageName: O.getOrUndefined(packageName),
              };
              yield* prepareReaderWorkspace(write, subject, packageName, scenario.present);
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

it.layer(NodeTestLayer, { concurrent: false, timeout: "30 seconds" })("directory fixture declaration guard", (it) => {
  const packet = "goals/speed-loop";
  const directory = `${packet}/ops/runner-burst`;
  const readme = `${directory}/README.md`;
  const script = `${directory}/teardown-burst-runners.sh`;
  for (const scenario of [
    {
      name: "absent declared",
      mode: "prune",
      present: false,
      replacementFile: false,
      keep: "",
      extra: "",
      missingReadme: false,
      skips: true,
      fails: false,
    },
    {
      name: "absent undeclared",
      mode: "none",
      present: false,
      replacementFile: false,
      keep: "",
      extra: "",
      missingReadme: false,
      skips: false,
      fails: true,
    },
    {
      name: "live owned replacement",
      mode: "owned",
      present: true,
      replacementFile: false,
      keep: "",
      extra: "launch-burst-runners.sh",
      missingReadme: false,
      skips: true,
      fails: false,
    },
    {
      name: "live ordinary upstream",
      mode: "none",
      present: true,
      replacementFile: false,
      keep: "",
      extra: "",
      missingReadme: false,
      skips: false,
      fails: false,
    },
    {
      name: "owned kept expected README",
      mode: "owned",
      present: true,
      replacementFile: false,
      keep: readme,
      extra: "",
      missingReadme: false,
      skips: false,
      fails: false,
    },
    {
      name: "owned kept third launcher",
      mode: "owned",
      present: true,
      replacementFile: false,
      keep: `${directory}/launch-burst-runners.sh`,
      extra: "launch-burst-runners.sh",
      missingReadme: false,
      skips: false,
      fails: true,
    },
    {
      name: "owned kept nested launcher",
      mode: "owned",
      present: true,
      replacementFile: false,
      keep: `${directory}/extra/launch.sh`,
      extra: "extra/launch.sh",
      missingReadme: false,
      skips: false,
      fails: true,
    },
    {
      name: "owned missing literal kept README",
      mode: "owned",
      present: true,
      replacementFile: false,
      keep: readme,
      extra: "",
      missingReadme: true,
      skips: false,
      fails: true,
    },
    {
      name: "owned glob-kept third launcher",
      mode: "owned",
      present: true,
      replacementFile: false,
      keep: `${directory}/*launch*.sh`,
      extra: "launch-burst-runners.sh",
      missingReadme: false,
      skips: false,
      fails: true,
    },

    {
      name: "owned file replacement",
      mode: "owned",
      present: true,
      replacementFile: true,
      keep: "",
      extra: "",
      missingReadme: false,
      skips: true,
      fails: false,
    },
    {
      name: "undeclared file replacement",
      mode: "none",
      present: true,
      replacementFile: true,
      keep: "",
      extra: "",
      missingReadme: false,
      skips: false,
      fails: true,
    },
    {
      name: "owned file with kept required README",
      mode: "owned",
      present: true,
      replacementFile: true,
      keep: readme,
      extra: "",
      missingReadme: false,
      skips: false,
      fails: true,
    },
    {
      name: "owned file with kept third launcher",
      mode: "owned",
      present: true,
      replacementFile: true,
      keep: `${directory}/launch-burst-runners.sh`,
      extra: "",
      missingReadme: false,
      skips: false,
      fails: true,
    },
    {
      name: "missing owned directory",
      mode: "owned",
      present: false,
      replacementFile: false,
      keep: "",
      extra: "",
      missingReadme: false,
      skips: true,
      fails: false,
    },
    {
      name: "missing owned directory with kept README",
      mode: "owned",
      present: false,
      replacementFile: false,
      keep: readme,
      extra: "",
      missingReadme: false,
      skips: false,
      fails: true,
    },
  ]) {
    it.effect(`burst directory guard: ${scenario.name}`, () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const root = yield* fs.makeTempDirectoryScoped();
        const write = yield* makeFixtureWriter(root);
        const declaration = yield* encodeBurstDeclaration(packet, scenario);
        yield* write("standards/checkout-prune.jsonc", declaration);
        yield* writeBurstContents(write, directory, scenario);
        const inventory = yield* loadCheckoutInventory(root, PrunableLeaves.make({ workspaces: [], packets: [] }));
        const ctx = recordingContext();
        let assertions = 0;
        const checked = yield* Effect.exit(
          Effect.gen(function* () {
            yield* skipWhenCheckoutDirectoryPruned(ctx, inventory, root, directory, [readme, script]);
            if (A.isReadonlyArrayNonEmpty(ctx.notes)) return;
            assertions += 1;
            const entries = yield* fs.readDirectory(path.join(root, directory));
            expect(A.sort(entries, Order.String)).toEqual(["README.md", "teardown-burst-runners.sh"]);
            const content = yield* fs.readFileString(path.join(root, readme));
            expect(content).toContain("The manual launch path was retired");
          }).pipe(Effect.catchCause(() => Effect.fail("directory-reader-failed")))
        );
        expect(A.length(ctx.notes)).toBe(scenario.skips ? 1 : 0);
        expect(assertions).toBe(scenario.skips ? 0 : 1);
        if (scenario.skips) expect(A.getUnsafe(ctx.notes, 0)).toContain(`packet ${packet}`);
        if (scenario.fails) assertExitFailure(checked, Cause.fail("directory-reader-failed"));
        else assertExitSuccess(checked, undefined);
      })
    );
  }
});
