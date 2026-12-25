/**
 * The status file as the tests compare it: state, failed cycles in a row,
 * label and time of the last success.
 */
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as O from "effect/Option";
import * as S from "effect/Schema";
import { DocketLoopStatus } from "@/docket/Status";
import { STATE_DIRECTORY } from "./Pipeline.ts";

export const STATUS_FILE = `${STATE_DIRECTORY}/status.json`;

const decodeStatus = S.decodeEffect(S.fromJsonString(DocketLoopStatus));

export const summaryOf = (status: DocketLoopStatus) => ({
  consecutiveFailures: status.consecutiveFailures,
  label: O.getOrElse(status.label, () => "none"),
  lastSuccessAt: O.match(status.lastSuccessAt, { onNone: () => "never", onSome: DateTime.formatIso }),
  state: status.state,
});

export const readStatus = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const contents = yield* fs.readFileString(STATUS_FILE);
  const status = yield* decodeStatus(contents);
  return summaryOf(status);
});
