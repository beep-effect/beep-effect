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
import * as S from "effect/Schema";
import { skipWhenCheckoutPathsPruned, skipWhenCheckoutPruned, skipWhenPruned } from "./support/CheckoutSkip.ts";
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

const readerFixtures: ReadonlyArray<readonly [string, string, string, O.Option<string>]> = [
  ["root config reader", "renovate.json", "renovate.json", O.none()],
  [
    "ci-runner-security policy",
    "packages/tooling/infra/turbo-cache/r2-pilot/policy-build-tools.txt",
    "packages/tooling/infra/turbo-cache",
    O.some("@beep/infra-turbo-cache"),
  ],
];
const readerCases = [
  { name: "missing", present: false },
  { name: "stale", present: true },
];

it.layer(NodeTestLayer, { concurrent: false, timeout: "30 seconds" })("checkout file readers", (it) => {
  for (const [surface, file, subject, packageName] of readerFixtures) {
    for (const scenario of readerCases) {
      it.effect(`${surface}: ${scenario.name} fails the original reader`, () =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          const root = yield* fs.makeTempDirectoryScoped();
          const write = yield* makeFixtureWriter(root);
          yield* prepareReaderWorkspace(write, subject, packageName, scenario.present);
          if (scenario.present) yield* write(file, "replacement with stale upstream content");
          const inventory = yield* loadCheckoutInventory(root, PrunableLeaves.make({ workspaces: [], packets: [] }));
          const ctx = recordingContext();
          skipWhenCheckoutPathsPruned(ctx, inventory, [file]);
          expect(ctx.notes).toEqual([]);

          const checked = yield* Effect.exit(
            Effect.gen(function* () {
              const content = yield* fs.readFileString(path.join(root, file));
              yield* Effect.fail("stale upstream fixture").pipe(
                Effect.when(Effect.succeed(content !== "upstream fixture"))
              );
            }).pipe(Effect.mapError(() => "stale upstream fixture"))
          );
          assertExitFailure(checked, Cause.fail("stale upstream fixture"));
        })
      );
    }
  }

  it.effect("a kept file keeps the multi-file reader strict in either input order", () =>
    Effect.gen(function* () {
      const readme = "goals/kept/ops/README.md";
      const script = "goals/leaf/ops/check.sh";
      const ctx = recordingContext();
      skipWhenCheckoutPathsPruned(ctx, inventory, [readme, script]);
      skipWhenCheckoutPathsPruned(inventory, [script, readme])(ctx);
      expect(ctx.notes).toEqual([]);
    })
  );
});
