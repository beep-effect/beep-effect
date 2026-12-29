import {
  downloadFeedArtifact,
  FEED_ARTIFACT_BYTES_MAX,
  FeedArtifactRef,
  readFeedArchive,
} from "@beep/repo-cli/commands/Ci";
import { describe, it } from "@effect/vitest";
import { assertInclude, deepStrictEqual, strictEqual } from "@effect/vitest/utils";
import * as A from "effect/Array";
import * as Effect from "effect/Effect";
import { pipe } from "effect/Function";
import * as R from "effect/Record";
import * as Str from "effect/String";
import { zipSync } from "fflate";
import { bytes, feedZip, gateRecordJson, gateReport, packageEntry, v1Json, v2Json } from "./support/FeedFixtures.ts";
import { provideBuilt, restRoutes } from "./support/RestRoutes.ts";

const PACKAGE = "packages/tooling/tool/cli";

const redRecord = gateRecordJson(
  gateReport({ gate: "test", subject: "@beep/repo-cli", messages: ["expected 2 to be 3", "expected [] to be empty"] })
);
const testEntry = packageEntry({ packageDir: PACKAGE, gate: "test", subject: "@beep/repo-cli" });
const checkEntry = packageEntry({ packageDir: PACKAGE, gate: "check", subject: "@beep/repo-cli" });
const CENTRAL_DIRECTORY_SIGNATURE = 0x02014b50;
const CENTRAL_ORIGINAL_SIZE_OFFSET = 24;

describe("feed artifact reader", () => {
  it.effect("refuses a body that is not a zip, and a zip with no task-outcome record", () =>
    Effect.gen(function* () {
      const notZip = yield* Effect.flip(readFeedArchive(bytes("not a zip"), "a", () => true));
      assertInclude(notZip.message, "is not a zip archive");
      const noRecord = yield* Effect.flip(
        readFeedArchive(
          zipSync({ "notes.json": bytes('{"note":1}'), ".beep/gates/test/1.json": bytes(redRecord) }),
          "b",
          () => true
        )
      );
      assertInclude(noRecord.message, "holds no task-outcome record");
      const padding = bytes(Str.repeat(1024 * 1024)(" "));
      const bomb = yield* Effect.flip(
        readFeedArchive(
          zipSync({
            "record.json": bytes(v1Json("SAST")),
            ...R.fromEntries(A.makeBy(8, (index) => [`pad-${index}.json`, padding] as const)),
          }),
          "bomb",
          () => true
        )
      );
      assertInclude(bomb.message, "declares more than 8388608 bytes of JSON entries");
    })
  );

  it.effect("reads stored entries from their local headers whatever the central directory declares", () =>
    Effect.gen(function* () {
      const payload = bytes(Str.repeat(600 * 1024)(" "));
      const zip = zipSync({
        "record.json": bytes(v1Json("SAST")),
        ...R.fromEntries(A.makeBy(3, (index) => [`pad-${index}.json`, [payload, { level: 0 }]] as const)),
      });
      const view = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
      const centralHeaders = A.filter(
        A.makeBy(zip.byteLength - 4, (offset) => offset),
        (offset) => view.getUint32(offset, true) === CENTRAL_DIRECTORY_SIGNATURE
      );
      A.forEach(centralHeaders, (offset) => view.setUint32(offset + CENTRAL_ORIGINAL_SIZE_OFFSET, 2, true));
      strictEqual(centralHeaders.length, 4);
      const feed = yield* readFeedArchive(zip, "stored", () => true);
      strictEqual(feed.record.job, "SAST");
    })
  );

  it.effect("lists an indexed record that is missing or not a gate record as unreadable", () =>
    Effect.gen(function* () {
      const broken = feedZip({
        recordJson: v2Json({ job: "Lint", reports: [testEntry, checkEntry] }),
        files: {
          [testEntry.record]: '{"version":"gate-report/v2"}',
        },
      });
      const feed = yield* readFeedArchive(broken.buffer as ArrayBuffer, "c", () => true);
      deepStrictEqual(feed.unreadable, [testEntry.record, checkEntry.record]);
      deepStrictEqual(feed.reports, []);
      strictEqual(feed.record.job, "Lint");
    })
  );

  it.effect("refuses an expired or oversized artifact before any request", () => {
    const transport = restRoutes(() => ({ json: {} }));
    return Effect.gen(function* () {
      const ref = (expired: boolean, size: number) =>
        FeedArtifactRef.make({ id: 1, name: "task-outcomes-1-1-x", expired, size_in_bytes: size });
      const expired = yield* Effect.flip(downloadFeedArtifact(ref(true, 1), () => true));
      const oversized = yield* Effect.flip(downloadFeedArtifact(ref(false, FEED_ARTIFACT_BYTES_MAX + 1), () => true));
      assertInclude(expired.message, "expired");
      assertInclude(oversized.message, `${FEED_ARTIFACT_BYTES_MAX}`);
      strictEqual(transport.calls.length, 0);
      const failed = yield* pipe(
        downloadFeedArtifact(ref(false, 1), () => true),
        Effect.flip,
        provideBuilt(restRoutes(() => ({ json: {}, status: 500 })).layer)
      );
      assertInclude(failed.message, "Failed to download artifact");
    }).pipe(provideBuilt(transport.layer));
  });
});
