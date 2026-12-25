/**
 * Live wiring proofs. Building these layer values touches no service: nothing
 * connects until a layer is launched, so this only proves the wiring composes
 * from a configuration.
 */
import { readDocketStateFile } from "@beep/law-practice-server/DocketIntake";
import { DocketIntakeError, DocketMatterLookup } from "@beep/law-practice-use-cases/DocketIntake";
import { M365AppOnlyConfigInput } from "@beep/m365";
import { Port } from "@beep/schema/Port";
import { it } from "@beep/test-runner";
import { describe, expect } from "@effect/vitest";
import { assertSome } from "@effect/vitest/utils";
import * as A from "effect/Array";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as O from "effect/Option";
import * as Redacted from "effect/Redacted";
import { DocketIntakeAppConfig } from "@/docket/Config";
import { makeDocketStateLayer, makeMatterLookupLayer } from "@/docket/Layer";
import { ReviewHubConfig } from "@/hub/Config";
import { main } from "@/Main";
import { liveWiring } from "@/Wiring";
import { CapturedLogs, CapturedLogsLayer } from "../support/Logs.ts";
import { fixtureConfig } from "./support/Config.ts";
import { FilesLayer, STATE_DIRECTORY } from "./support/Pipeline.ts";

describe("@beep/practice-service docket live wiring", () => {
  it("composes the pipeline, dry-run and mailbox layers from a configuration", () => {
    const options = { config: fixtureConfig, initialSince: "2030-01-01T06:00:00.000Z" };
    const intake = liveWiring.intake(options);
    const dryRun = liveWiring.dryRun({ ...options, directory: "/fixture/state/docket-intake/dry-run" });
    const mailbox = liveWiring.mailbox(M365AppOnlyConfigInput.make(fixtureConfig.appOnly));

    expect([Layer.isLayer(intake), Layer.isLayer(dryRun), Layer.isLayer(mailbox)]).toStrictEqual([true, true, true]);
  });

  it("composes the review hub's server from its settings", () => {
    const hub = liveWiring.hub(
      ReviewHubConfig.make({
        allowedLogins: ["attorney@example.test"],
        apiToken: Redacted.make("synthetic-test-token-with-32-characters"),
        dataDirectory: "/fixture/review-hub",
        port: Port.make(8787),
      })
    );

    expect(Layer.isLayer(hub)).toBe(true);
  });

  it("composes the pipeline over a practice-KG bundle and a docket sheet export when both are configured", () => {
    const config = DocketIntakeAppConfig.make({
      ...fixtureConfig,
      docketSheetCsv: O.some("/fixture/docket-sheet.csv"),
      kgBundleDirectory: O.some("/fixture/practice-kg-bundle"),
    });

    expect(Layer.isLayer(liveWiring.intake({ config, initialSince: "2030-01-01T06:00:00.000Z" }))).toBe(true);
  });

  it("exposes the command line as one program", () => {
    expect(Effect.isEffect(main)).toBe(true);
  });

  it.layer(FilesLayer, { timeout: "10 seconds" })((it) => {
    it.effect(
      "keeps the start time of a first start that fails at the mailbox, so a later start does not skip the mail since",
      Effect.fnUntraced(function* () {
        const graphDown = DocketIntakeError.make({ cause: "transport", scope: "service", stage: "mailbox" });
        const failedStart = (initialSince: string) =>
          graphDown.pipe(
            Effect.fail,
            Layer.effectDiscard,
            Layer.provide(makeDocketStateLayer({ config: fixtureConfig, initialSince })),
            Layer.launch,
            Effect.flip
          );

        const failures = yield* Effect.forEach(["2030-01-01T06:00:00.000Z", "2030-01-02T06:00:00.000Z"], failedStart, {
          concurrency: 1,
        });
        const state = yield* readDocketStateFile(STATE_DIRECTORY);

        expect(failures).toStrictEqual([graphDown, graphDown]);
        assertSome(state.cursor, "2030-01-01T06:00:00.000Z");
      })
    );
  });

  it.layer(Layer.merge(FilesLayer, CapturedLogsLayer), { timeout: "10 seconds" })((it) => {
    it.effect(
      "starts without the matter lookup when the knowledge bundle is not set, missing or unreadable",
      Effect.fnUntraced(function* () {
        const fs = yield* FileSystem.FileSystem;
        const logs = yield* CapturedLogs;
        yield* fs.makeDirectory("/fixture/broken-bundle", { recursive: true });
        yield* fs.writeFileString("/fixture/broken-bundle/bundle.manifest.json", "not a manifest");

        const causes = yield* Effect.forEach(
          [O.none(), O.some("/fixture/missing-bundle"), O.some("/fixture/broken-bundle")],
          Effect.fnUntraced(function* (directory) {
            const services = yield* directory.pipe(makeMatterLookupLayer, Layer.build);
            const failure = yield* Effect.flip(Context.get(services, DocketMatterLookup).lookup(["FIX-0001"]));
            return failure.cause;
          }),
          { concurrency: 1 }
        );
        const lines = yield* logs.named("docket intake runs without the matter lookup");

        expect(causes).toStrictEqual(A.replicate("practice-kg-lookup-not-wired", 3));
        expect(lines).toStrictEqual(
          A.map(["not-set", "unreadable", "unreadable"], (knowledgeBundle) => ({
            level: "Warn",
            parts: ["docket intake runs without the matter lookup", { knowledgeBundle }],
          }))
        );
      })
    );
  });
});
