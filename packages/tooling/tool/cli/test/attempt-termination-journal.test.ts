import {
  acquireJournalFileLock,
  appendEncodedAttemptJournalEvent,
  processStartIdentityForPid,
  reconcileAttemptJournal,
  reconcileAttemptJournalsForCheckout,
  releaseJournalFileLock,
  withJournalFileLock,
} from "@beep/repo-cli/test/RepoRun";
import { NodeCrypto, NodeServices } from "@effect/platform-node";
import { expect, it } from "@effect/vitest";
import * as A from "effect/Array";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import { flow } from "effect/Function";
import * as Layer from "effect/Layer";
import * as O from "effect/Option";
import * as Path from "effect/Path";
import * as Result from "effect/Result";
import * as S from "effect/Schema";
import * as Str from "effect/String";
import * as TestClock from "effect/testing/TestClock";

const encode = flow(S.encodeUnknownResult(S.fromJsonString(S.Unknown)), Result.getOrThrow);
const schemaVersion = "yeet-attempt-journal/v1";
const startedAt = "1969-12-01T00:00:00.000Z";
const attemptId = (n: number) => `00000000-0000-4000-8000-${Str.padStart(12, "0")(String(n))}`;
const start = (n: number, facts: object = {}) =>
  encode({ schemaVersion, _tag: "attempt-started", startedAt, attemptId: attemptId(n), ...facts });
const finish = (n: number) =>
  encode({ schemaVersion, _tag: "attempt-finished", recordedAt: startedAt, attemptId: attemptId(n) });
const entry = Effect.fnUntraced(function* () {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const root = yield* fs.makeTempDirectoryScoped();
  const directory = path.join(root, ".beep", "yeet", "runs", "one");
  yield* fs.makeDirectory(directory, { recursive: true });
  return { fs, root, file: path.join(directory, "attempts.ndjson") };
});

it.layer(Layer.merge(NodeServices.layer, NodeCrypto.layer), { timeout: "40 seconds" })((it) => {
  it.effect("reconciles dead, stale and legacy owners once and leaves verified live owners open", () =>
    Effect.gen(function* () {
      const { fs, root, file } = yield* entry();
      const identity = yield* processStartIdentityForPid(process.pid);
      const live = start(4, { ownerPid: process.pid, ownerProcStart: O.getOrThrow(identity) });
      const recent = start(5, { ownerPid: process.pid, startedAt: "1970-01-01T00:00:00.000Z" });
      const lines = [
        start(1),
        start(2, { ownerPid: 2147483647 }),
        start(3, { ownerPid: process.pid }),
        live,
        recent,
        "opaque",
        "{",
      ];
      yield* fs.writeFileString(file, A.join(lines, "\n"));
      const first = yield* reconcileAttemptJournalsForCheckout(root);
      expect(first).toBe(3);
      const before = yield* fs.readFileString(file);
      expect(before).toContain("legacy-unowned-start");
      expect(before).toContain("owner-dead");
      expect(before).toContain("stale-unverifiable-owner");
      expect(before).toContain(`${live}\n${recent}\nopaque\n`);
      const second = yield* reconcileAttemptJournal(file);
      const after = yield* fs.readFileString(file);
      expect(second).toBe(0);
      expect(after).toEqual(before);
    })
  );

  it.effect("protects a whole reconciliation batch and compacts older pairs with their receipt", () =>
    Effect.gen(function* () {
      const { fs, file } = yield* entry();
      const originals = A.map(A.range(1, 51), (n) => start(n));
      yield* fs.writeFileString(file, A.join([...originals, "opaque", start(52), finish(52)], "\n"));
      const closed = yield* reconcileAttemptJournal(file);
      expect(closed).toBe(51);
      const protectedRows = yield* fs.readFileString(file);
      expect(protectedRows).toContain(finish(52));
      const prior = encode({
        schemaVersion,
        _tag: "journal-compacted",
        recordedAt: startedAt,
        oldestEvictedRecordedAt: startedAt,
        evictedCount: 1,
      });
      yield* appendEncodedAttemptJournalEvent(file, prior, "journal-compacted");
      const compacted = yield* fs.readFileString(file);
      expect(compacted).toContain("opaque\n");
      expect(compacted).not.toContain(finish(52));
      expect(compacted).toContain('"evictedCount":5');
      yield* appendEncodedAttemptJournalEvent(file, finish(60), "attempt-finished");
      yield* appendEncodedAttemptJournalEvent(file, finish(60), "attempt-finished");
      const final = yield* fs.readFileString(file);
      expect(Str.split(final, finish(60))).toHaveLength(2);
      expect(final).toContain('"evictedCount":7');
    })
  );

  it.effect("leaves a live lock intact and reports a missing journal without opening it", () =>
    Effect.gen(function* () {
      const { fs, file } = yield* entry();
      const missing = yield* reconcileAttemptJournal(file);
      expect(missing).toBe(0);
      yield* fs.writeFileString(file, "");
      const lock = `${file}.lock`;
      const token = `${process.pid}:${attemptId(1)}`;
      const acquired = yield* acquireJournalFileLock(lock, token, 1);
      expect(acquired).toBe(true);
      const append = yield* Effect.flip(appendEncodedAttemptJournalEvent(file, finish(1), "attempt-finished", 1));
      expect(append.message).toContain("stayed busy");
      const read = yield* Effect.flip(reconcileAttemptJournal(file)).pipe(
        Effect.ensuring(releaseJournalFileLock(lock, token))
      );
      expect(read.message).toContain("could not reconcile owners");
      const contents = yield* withJournalFileLock(lock, () => fs.readFileString(file));
      expect(contents).toBe("");
    }).pipe(TestClock.withLive)
  );
});
