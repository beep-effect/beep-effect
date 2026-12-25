import * as NodeModule from "node:module";
import * as NodeOS from "node:os";
import { it } from "@beep/test-runner";
import { FileSystem, Path } from "@beep/utils";
import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import { expect } from "@effect/vitest";
import * as SecureRandom from "effect/crypto/SecureRandom";
import * as Effect from "effect/Effect";

const NFS: typeof import("node:fs") = NodeModule.createRequire(import.meta.url)("node:fs");

const makeTempDir = Effect.fn("FileSystemTest.makeTempDir")(function* () {
  const crypto = yield* SecureRandom.SecureRandom;
  const uuid = yield* crypto.uuidV4();
  const dir = Path.join(NodeOS.tmpdir(), `beep-fs-${uuid}`);
  return yield* Effect.acquireRelease(
    Effect.sync(() => {
      NFS.mkdirSync(dir, { recursive: true });
      return dir;
    }),
    (directory) => Effect.sync(() => NFS.rmSync(directory, { recursive: true, force: true }))
  );
});

it.layer(NodeCrypto.layer, { timeout: "5 seconds" })("FileSystem sync wrappers", (it) => {
  it.effect(
    "existsSync reports presence without a failure channel",
    Effect.fnUntraced(function* () {
      const dir = yield* makeTempDir();
      const file = Path.join(dir, "present.txt");
      NFS.writeFileSync(file, "x");
      const present = yield* FileSystem.existsSync(file);
      expect(present).toBe(true);
      const absent = yield* FileSystem.existsSync(Path.join(dir, "absent.txt"));
      expect(absent).toBe(false);
    })
  );
});
