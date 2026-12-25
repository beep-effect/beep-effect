import { MemoryFileSystem } from "@beep/memfs/MemoryFileSystem";
import { ProofLedgerLocation, resolveProofLedgerLocation } from "@beep/repo-cli/test/Yeet";
import * as NodePath from "@effect/platform-node/NodePath";
import { expect, it } from "@effect/vitest";
import * as A from "effect/Array";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";

const MemoryLayer = Layer.mergeAll(MemoryFileSystem.layer, NodePath.layer);

const cloneWithLane = Effect.fn("YeetLedgerLocationTest.cloneWithLane")(function* (relativeGitdir: boolean) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const base = yield* fs.makeTempDirectoryScoped({ prefix: "yeet-ledger-clone-" });
  const clone = path.join(base, "repo");
  const lane = path.join(base, "repo-worktrees", "lane");
  const gitDir = path.join(clone, ".git", "worktrees", "lane");
  yield* fs.makeDirectory(gitDir, { recursive: true });
  yield* fs.makeDirectory(lane, { recursive: true });
  yield* fs.writeFileString(path.join(gitDir, "commondir"), "../..\n");
  const target = relativeGitdir ? path.relative(lane, gitDir) : gitDir;
  yield* fs.writeFileString(path.join(lane, ".git"), `gitdir: ${target}\n`);
  return { clone, lane };
});

it.layer(MemoryLayer, { timeout: "30 seconds" })("yeet ledger location", (it) => {
  it.effect(
    "resolves a primary clone and a plain directory to themselves",
    Effect.fnUntraced(function* () {
      const fs = yield* FileSystem.FileSystem;
      const { clone } = yield* cloneWithLane(false);
      const plain = yield* fs.makeTempDirectoryScoped({ prefix: "yeet-ledger-plain-" });
      const roots = [clone, plain];
      const locations = yield* Effect.forEach(roots, (root) => resolveProofLedgerLocation(root), { concurrency: 1 });
      expect(locations).toStrictEqual(
        A.map(roots, (root) => ProofLedgerLocation.make({ originRoot: root, ledgerRoot: root }))
      );
    })
  );

  it.effect(
    "resolves a linked worktree to its owning clone through an absolute or a relative gitdir",
    Effect.fnUntraced(function* () {
      const absolute = yield* cloneWithLane(false);
      const fromAbsolute = yield* resolveProofLedgerLocation(absolute.lane);
      expect(fromAbsolute).toStrictEqual(
        ProofLedgerLocation.make({ originRoot: absolute.lane, ledgerRoot: absolute.clone })
      );
      const relative = yield* cloneWithLane(true);
      const fromRelative = yield* resolveProofLedgerLocation(relative.lane);
      expect(fromRelative).toStrictEqual(
        ProofLedgerLocation.make({ originRoot: relative.lane, ledgerRoot: relative.clone })
      );
    })
  );

  it.effect(
    "keeps the ledger inside a common dir not named .git",
    Effect.fnUntraced(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const base = yield* fs.makeTempDirectoryScoped({ prefix: "yeet-ledger-bare-common-" });
      const common = path.join(base, "repo.git");
      const gitDir = path.join(common, "worktrees", "lane");
      const lane = path.join(base, "lane");
      yield* fs.makeDirectory(gitDir, { recursive: true });
      yield* fs.makeDirectory(lane, { recursive: true });
      yield* fs.writeFileString(path.join(gitDir, "commondir"), "../..\n");
      yield* fs.writeFileString(path.join(lane, ".git"), `gitdir: ${gitDir}\n`);
      const location = yield* resolveProofLedgerLocation(lane);
      expect(location).toStrictEqual(ProofLedgerLocation.make({ originRoot: lane, ledgerRoot: common }));
    })
  );

  it.effect(
    "keeps the ledger inside a separated git dir that has no commondir file",
    Effect.fnUntraced(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const base = yield* fs.makeTempDirectoryScoped({ prefix: "yeet-ledger-separate-git-dir-" });
      const gitDir = path.join(base, "store", "repo.git");
      const checkout = path.join(base, "checkout");
      yield* fs.makeDirectory(gitDir, { recursive: true });
      yield* fs.makeDirectory(checkout, { recursive: true });
      yield* fs.writeFileString(path.join(checkout, ".git"), "gitdir: ../store/repo.git\n");
      const location = yield* resolveProofLedgerLocation(checkout);
      expect(location).toStrictEqual(ProofLedgerLocation.make({ originRoot: checkout, ledgerRoot: gitDir }));
    })
  );

  it.effect(
    "refuses a .git file that names no gitdir",
    Effect.fnUntraced(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const root = yield* fs.makeTempDirectoryScoped({ prefix: "yeet-ledger-gitfile-" });
      yield* fs.writeFileString(path.join(root, ".git"), "not a gitfile\n");
      const error = yield* resolveProofLedgerLocation(root).pipe(Effect.flip);
      expect(error._tag).toBe("YeetCommandError");
      expect(error.message).toContain('without a "gitdir:" line');
    })
  );
});
