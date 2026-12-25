/**
 * A synthetic service configuration for the app's proofs.
 */
import { M365AppOnlyConfigInput, M365CertificateCredential } from "@beep/m365";
import { UnitInterval } from "@beep/schema/UnitInterval";
import * as DateTime from "effect/DateTime";
import * as O from "effect/Option";
import * as Redacted from "effect/Redacted";
import * as Str from "effect/String";
import { DocketIntakeAppConfig } from "@/docket/Config";
import { MAILBOX, STATE_DIRECTORY } from "./Pipeline.ts";

export { STATE_DIRECTORY } from "./Pipeline.ts";

/** A synthetic certificate thumbprint of the 64 hex digits the loader accepts. */
export const FIXTURE_THUMBPRINT = Str.repeat(32)("AB");

export const fixtureEnv = {
  DOCKET_INTAKE_CERT_PRIVATE_KEY: "fixture-private-key",
  DOCKET_INTAKE_CERT_THUMBPRINT_SHA256: FIXTURE_THUMBPRINT,
  DOCKET_INTAKE_CLIENT_ID: "client-id",
  DOCKET_INTAKE_MAILBOX: MAILBOX,
  DOCKET_INTAKE_START_AT: "2030-01-01T06:00:00Z",
  DOCKET_INTAKE_STATE_DIR: STATE_DIRECTORY,
  DOCKET_INTAKE_TENANT_ID: "tenant-id",
  DOCKET_INTAKE_TIME_ZONE: "America/Chicago",
};

export const fixtureConfig = DocketIntakeAppConfig.make({
  appOnly: M365AppOnlyConfigInput.make({
    clientId: "client-id",
    credential: M365CertificateCredential.make({
      privateKey: Redacted.make("fixture-private-key"),
      thumbprintSha256: FIXTURE_THUMBPRINT,
    }),
    tenantId: "tenant-id",
  }),
  mailbox: MAILBOX,
  maxConsecutiveFailures: 2,
  reviewAcceptThreshold: UnitInterval.make(0.85),
  reviewMaxRounds: 3,
  reviewNegatives: true,
  startAt: O.none(),
  stateDirectory: STATE_DIRECTORY,
  timeZone: DateTime.zoneMakeNamedUnsafe("America/Chicago"),
});
