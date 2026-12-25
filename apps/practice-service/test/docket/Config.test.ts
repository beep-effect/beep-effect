/**
 * Configuration decoding proofs. Every value is synthetic.
 */
import { M365AppOnlyCredential } from "@beep/m365";
import { it } from "@beep/test-runner";
import { describe, expect } from "@effect/vitest";
import { assertNone, assertSome, assertTrue } from "@effect/vitest/utils";
import * as ConfigProvider from "effect/ConfigProvider";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as O from "effect/Option";
import * as Redacted from "effect/Redacted";
import * as Str from "effect/String";
import { DocketIntakeAppConfigFromEnv } from "@/docket/Config";
import { FIXTURE_THUMBPRINT } from "./support/Config.ts";

const required = {
  DOCKET_INTAKE_CERT_PRIVATE_KEY: "fixture-private-key",
  DOCKET_INTAKE_CERT_THUMBPRINT_SHA256: FIXTURE_THUMBPRINT,
  DOCKET_INTAKE_CLIENT_ID: "client-id",
  DOCKET_INTAKE_MAILBOX: "docket@fixture.invalid",
  DOCKET_INTAKE_TENANT_ID: "tenant-id",
  DOCKET_INTAKE_TIME_ZONE: "America/Chicago",
  HOME: "/home/fixture",
};

const load = (env: Readonly<Record<string, string>>) =>
  DocketIntakeAppConfigFromEnv.pipe(
    Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromUnknown(env))
  );

describe("@beep/practice-service docket configuration", () => {
  it.effect(
    "applies the defaults: negatives are reviewed, three review rounds at 0.85, no start time, state under the home directory",
    Effect.fnUntraced(function* () {
      const config = yield* load(required);

      expect(config.reviewNegatives).toBe(true);
      expect([config.reviewMaxRounds, config.reviewAcceptThreshold]).toStrictEqual([3, 0.85]);
      expect(config.maxConsecutiveFailures).toBe(6);
      assertNone(config.startAt);
      assertNone(config.kgBundleDirectory);
      assertNone(config.docketSheetCsv);
      assertNone(config.reviewHubDirectory);
      expect(config.stateDirectory).toBe("/home/fixture/.local/state/beep/docket-intake");
      expect(DateTime.zoneToString(config.timeZone)).toBe("America/Chicago");
      expect([config.appOnly.tenantId, config.appOnly.clientId, config.mailbox]).toStrictEqual([
        "tenant-id",
        "client-id",
        "docket@fixture.invalid",
      ]);
      const certificate = O.liftPredicate(
        config.appOnly.credential,
        M365AppOnlyCredential.guards.M365CertificateCredential
      );
      assertSome(
        O.map(certificate, ({ privateKey }) => Redacted.value(privateKey)),
        "fixture-private-key"
      );
      assertSome(
        O.map(certificate, ({ privateKey }) => Str.includes("fixture-private-key")(`${privateKey}`)),
        false
      );
    })
  );

  it.effect(
    "reads the optional settings and prefers an explicit state directory over the XDG state home",
    Effect.fnUntraced(function* () {
      const xdg = yield* load({ ...required, XDG_STATE_HOME: "/var/fixture/state" });
      const explicit = yield* load({
        ...required,
        DOCKET_INTAKE_DOCKET_SHEET_CSV: "/srv/fixture/docket-sheet.csv",
        DOCKET_INTAKE_KG_BUNDLE_DIR: "/srv/fixture/practice-kg-bundle",
        DOCKET_INTAKE_MAX_CONSECUTIVE_FAILURES: "2",
        DOCKET_INTAKE_REVIEW_ACCEPT_THRESHOLD: "0.9",
        DOCKET_INTAKE_REVIEW_MAX_ROUNDS: "5",
        DOCKET_INTAKE_REVIEW_NEGATIVES: "false",
        DOCKET_INTAKE_START_AT: "2030-01-01T06:00:00Z",
        DOCKET_INTAKE_STATE_DIR: "/srv/fixture/docket",
        PRACTICE_REVIEW_HUB_DATA_DIR: "/srv/fixture/review-hub",
        XDG_STATE_HOME: "/var/fixture/state",
      });

      expect(xdg.stateDirectory).toBe("/var/fixture/state/beep/docket-intake");
      expect(explicit.stateDirectory).toBe("/srv/fixture/docket");
      expect(explicit.reviewNegatives).toBe(false);
      expect([explicit.reviewMaxRounds, explicit.reviewAcceptThreshold]).toStrictEqual([5, 0.9]);
      expect(explicit.maxConsecutiveFailures).toBe(2);
      assertSome(O.map(explicit.startAt, DateTime.formatIso), "2030-01-01T06:00:00.000Z");
      assertSome(explicit.kgBundleDirectory, "/srv/fixture/practice-kg-bundle");
      assertSome(explicit.docketSheetCsv, "/srv/fixture/docket-sheet.csv");
      assertSome(explicit.reviewHubDirectory, "/srv/fixture/review-hub");
    })
  );

  it.effect(
    "fails when a required setting is missing or a setting is out of range, the time zone and the review loop included",
    Effect.fnUntraced(function* () {
      const { DOCKET_INTAKE_TIME_ZONE: _zone, ...withoutZone } = required;
      const { DOCKET_INTAKE_MAILBOX: _mailbox, ...withoutMailbox } = required;

      const results = yield* Effect.all(
        [
          Effect.exit(load(withoutZone)),
          Effect.exit(load(withoutMailbox)),
          Effect.exit(load({ ...required, DOCKET_INTAKE_CERT_THUMBPRINT_SHA256: "AB12" })),
          Effect.exit(load({ ...required, DOCKET_INTAKE_CERT_PRIVATE_KEY: "op://fixture/docket/key" })),
          Effect.exit(load({ ...required, DOCKET_INTAKE_TIME_ZONE: "Fixture/Nowhere" })),
          Effect.exit(load({ ...required, DOCKET_INTAKE_START_AT: "next Tuesday" })),
          Effect.exit(load({ ...required, DOCKET_INTAKE_MAX_CONSECUTIVE_FAILURES: "0" })),
          Effect.exit(load({ ...required, DOCKET_INTAKE_MAX_CONSECUTIVE_FAILURES: "2.5" })),
          Effect.exit(load({ ...required, DOCKET_INTAKE_MAX_CONSECUTIVE_FAILURES: "often" })),
          Effect.exit(load({ ...required, DOCKET_INTAKE_REVIEW_MAX_ROUNDS: "0" })),
          Effect.exit(load({ ...required, DOCKET_INTAKE_REVIEW_MAX_ROUNDS: "11" })),
          Effect.exit(load({ ...required, DOCKET_INTAKE_REVIEW_MAX_ROUNDS: "2.5" })),
          Effect.exit(load({ ...required, DOCKET_INTAKE_REVIEW_ACCEPT_THRESHOLD: "1.2" })),
          Effect.exit(load({ ...required, DOCKET_INTAKE_REVIEW_ACCEPT_THRESHOLD: "-0.1" })),
          Effect.exit(load({ ...required, DOCKET_INTAKE_REVIEW_ACCEPT_THRESHOLD: "high" })),
        ],
        { concurrency: 1 }
      );

      for (const result of results) {
        result.pipe(Exit.isFailure, assertTrue);
      }
    })
  );
});
