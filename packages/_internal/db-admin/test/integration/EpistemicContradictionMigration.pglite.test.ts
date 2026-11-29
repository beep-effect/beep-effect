import * as NodeURL from "node:url";
import * as NodeUtil from "node:util";
import { Evidence } from "@beep/epistemic-domain/entities/Evidence";
import { EvidenceVerification as EvidenceVerificationModel } from "@beep/epistemic-domain/entities/EvidenceVerification";
import {
  EvidenceVerificationManifestation,
  evidenceVerificationManifestationKey,
} from "@beep/epistemic-domain/values/EvidenceVerification";
import { DbSchema as EpistemicDbSchema } from "@beep/epistemic-tables";
import { fromEvidenceRow, toEvidenceInsert } from "@beep/epistemic-tables/entities/Evidence";
import { toEvidenceVerificationInsert } from "@beep/epistemic-tables/entities/EvidenceVerification";
import { makeDrizzle, migrate } from "@beep/postgres";
import { it } from "@beep/test-runner";
import {
  makePgliteIntegrationGate,
  makePgliteSqlTestLayer,
  productEntityFixtureInput,
  TestDatabaseInfo,
} from "@beep/test-utils";
import { A } from "@beep/utils";
import { describe, expect } from "@effect/vitest";
import { assertTrue } from "@effect/vitest/utils";
import { btree_gist } from "@electric-sql/pglite/contrib/btree_gist";
import * as Effect from "effect/Effect";
import { pipe } from "effect/Function";
import * as Layer from "effect/Layer";
import * as O from "effect/Option";
import * as Order from "effect/Order";
import * as S from "effect/Schema";
import * as Str from "effect/String";
import * as SqlClient from "effect/sql/SqlClient";
import * as SqlSchema from "effect/sql/SqlSchema";

const { shouldRunPgliteIntegration } = makePgliteIntegrationGate();
const migrationsFolder = NodeURL.fileURLToPath(new URL("../../drizzle", import.meta.url));
const makeMigrationProofLayer = () =>
  Layer.fresh(makePgliteSqlTestLayer({ inProcess: { extensions: { btree_gist } }, mode: "in-process" }));

const decodeEvidence = S.decodeUnknownEffect(Evidence);
const decodeEvidenceVerification = S.decodeUnknownEffect(EvidenceVerificationModel);

const expectedVerificationConstraints: ReadonlyArray<string> = [
  "epistemic_evidence_verification_evidence_fk",
  "epistemic_evidence_verification_manifestation_sha256",
  "epistemic_evidence_verification_manifestation_unique",
  "epistemic_evidence_verification_pkey",
];

const expectedVerificationTriggers: ReadonlyArray<string> = [
  "epistemic_evidence_verification_append_only",
  "epistemic_evidence_verification_block_truncate",
];

const sortedNames = (names: ReadonlyArray<string>): ReadonlyArray<string> => A.sort(names, Order.String);

const CandidateIdRow = S.Struct({ id: S.Finite });

if (!shouldRunPgliteIntegration) {
  describe.skip("db-admin epistemic-contradiction migration PgLite integration", () => {});
} else {
  describe("db-admin epistemic-contradiction migration PgLite integration", { concurrent: false }, () => {
    it.layer(makeMigrationProofLayer(), { timeout: "2 minutes" })((it) => {
      it.effect(
        "migrates the tenant-bound append-only evidence-verification sidecar",
        Effect.fnUntraced(function* () {
          const info = yield* TestDatabaseInfo;
          const db = yield* makeDrizzle();
          const migrationsSchema = pipe(
            info.schema,
            O.getOrElse(() => "drizzle")
          );
          yield* migrate(db, { migrationsFolder, migrationsSchema });

          const sql = (yield* SqlClient.SqlClient).withoutTransforms();
          const constraintRows = yield* SqlSchema.findAll({
            Request: S.Void,
            Result: S.Struct({ conname: S.String }),
            execute: () => sql`
              SELECT constraint_class.conname
              FROM pg_constraint AS constraint_class
              JOIN pg_class AS table_class ON table_class.oid = constraint_class.conrelid
              WHERE table_class.relname = 'epistemic_evidence_verification'
                AND constraint_class.contype IN ('c', 'f', 'p', 'u')
            `,
          })();
          const triggerRows = yield* SqlSchema.findAll({
            Request: S.Void,
            Result: S.Struct({ tgname: S.String }),
            execute: () => sql`
              SELECT trigger_class.tgname
              FROM pg_trigger AS trigger_class
              JOIN pg_class AS table_class ON table_class.oid = trigger_class.tgrelid
              WHERE table_class.relname = 'epistemic_evidence_verification'
                AND NOT trigger_class.tgisinternal
            `,
          })();

          expect(sortedNames(A.map(constraintRows, (row) => row.conname))).toEqual(expectedVerificationConstraints);
          expect(sortedNames(A.map(triggerRows, (row) => row.tgname))).toEqual(expectedVerificationTriggers);

          const evidence = yield* decodeEvidence({
            ...productEntityFixtureInput("EpistemicEvidence", 41),
            artifactFixtureKey: "artifact:contradiction-migration",
            span: {
              version: "evidence-position/v2",
              position: { endChar: 8, quote: "amount A", startChar: 0 },
              extractorConfidence: {
                _tag: "Present",
                value: { _tag: "ReportedConfidence", value: 0.95, method: "synthetic-fixture" },
              },
            },
            spanFixtureKey: "span:contradiction-migration",
          });
          const evidenceInsert = yield* Effect.fromResult(toEvidenceInsert(evidence));
          const evidenceRows = yield* db.insert(EpistemicDbSchema.evidence).values(evidenceInsert).returning();
          const persistedEvidence = yield* pipe(
            evidenceRows,
            A.head,
            O.match({
              onNone: () => Effect.die("expected the persisted evidence row"),
              onSome: (row) => Effect.fromResult(fromEvidenceRow(row)),
            })
          );
          const uncheckedVerification = yield* decodeEvidenceVerification({
            ...productEntityFixtureInput("EpistemicEvidenceVerification", 41),
            evidenceId: persistedEvidence.id,
            manifestationKey: Str.repeat(64)("a"),
            verifiedAnchor: {
              anchor: {
                endChar: 8,
                quote: "amount A",
                startChar: 0,
              },
              source: {
                extractor: {
                  name: "utf8",
                  version: "1",
                },
                locator: "sources/contradiction-migration.txt",
                normalizationVersion: "1",
                scopeRef: "workspace:1",
                sourceDigest: "sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
                sourceRef: "source:contradiction-migration",
                textDigest: "sha256:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
              },
            },
          });
          const manifestationKey = yield* Effect.fromResult(
            evidenceVerificationManifestationKey(
              EvidenceVerificationManifestation.make({
                evidenceId: uncheckedVerification.evidenceId,
                verifiedAnchor: uncheckedVerification.verifiedAnchor,
              })
            )
          );
          const verification = EvidenceVerificationModel.make({
            ...uncheckedVerification,
            manifestationKey,
          });
          const verificationInsert = yield* Effect.fromResult(
            toEvidenceVerificationInsert(verification, persistedEvidence)
          );
          yield* db.insert(EpistemicDbSchema.evidenceVerification).values(verificationInsert);

          const rows = yield* db.select().from(EpistemicDbSchema.evidenceVerification);
          expect(rows).toHaveLength(1);
          expect(rows[0]?.evidenceId).toBe(1);

          const mutation = yield* Effect.flip(sql`
            UPDATE epistemic_evidence_verification
            SET manifestation_key = ${Str.repeat(64)("b")}
            WHERE evidence_id = 1
          `);
          expect(
            NodeUtil.inspect(mutation, { depth: 10 }),
            "the append-only trigger denies a direct edit; the edit runs last: PGlite rolls the session back after an intentional failure"
          ).toContain("append-only");
        }),
        120_000
      );

      it.effect(
        "enforces tenant-bound contradiction identities, digests, and append-only records",
        Effect.fnUntraced(function* () {
          const info = yield* TestDatabaseInfo;
          const db = yield* makeDrizzle();
          const migrationsSchema = pipe(
            info.schema,
            O.getOrElse(() => "drizzle")
          );
          yield* migrate(db, { migrationsFolder, migrationsSchema });

          const sql = (yield* SqlClient.SqlClient).withoutTransforms();
          const candidateRows = yield* SqlSchema.findAll({
            Request: S.Void,
            Result: CandidateIdRow,
            execute: () => sql`
              INSERT INTO epistemic_contradiction_candidate (
                created_at, created_by_principal, org_id, row_version, schema_version, source,
                updated_at, updated_by_principal, candidate_key, candidate_digest, assessment,
                match_basis, belief_pair, recorded_at, valid_from, valid_to, entity_type, public_id
              ) VALUES (
                1000, '{"component":"Runtime","kind":"System"}'::jsonb, 1, 1, '0.0.0', 'System',
                1000, '{"component":"Runtime","kind":"System"}'::jsonb, ${Str.repeat(64)("c")}, ${Str.repeat(64)("d")},
                '{"confidence":0.95,"proposals":[]}'::jsonb, '{}'::jsonb, '{}'::jsonb,
                1000, 1000, NULL, 'EpistemicContradictionCandidate',
                'epistemic_contradiction_candidate_amigrationproof'
              )
              RETURNING id
            `,
          })();
          const candidateId = yield* pipe(
            candidateRows,
            A.head,
            O.match({
              onNone: () => Effect.die("expected the contradiction candidate seed row"),
              onSome: (row) => Effect.succeed(row.id),
            })
          );

          yield* sql`
            INSERT INTO epistemic_contradiction_receipt (
              created_at, created_by_principal, org_id, row_version, schema_version, source,
              updated_at, updated_by_principal, candidate_id, receipt_key, received_at,
              received_by, entity_type, public_id
            ) VALUES (
              1000, '{"component":"Runtime","kind":"System"}'::jsonb, 1, 1, '0.0.0', 'System',
              1000, '{"component":"Runtime","kind":"System"}'::jsonb, ${candidateId}, ${Str.repeat(64)("e")}, 1000,
              '{"component":"Runtime","kind":"System"}'::jsonb, 'EpistemicContradictionReceipt',
              'epistemic_contradiction_receipt_amigrationproof'
            )
          `;
          const duplicateCandidate = yield* Effect.flip(sql`
            INSERT INTO epistemic_contradiction_candidate (
              created_at, created_by_principal, org_id, row_version, schema_version, source,
              updated_at, updated_by_principal, candidate_key, candidate_digest, assessment,
              match_basis, belief_pair, recorded_at, valid_from, valid_to, entity_type, public_id
            ) VALUES (
              1001, '{"component":"Runtime","kind":"System"}'::jsonb, 1, 1, '0.0.0', 'System',
              1001, '{"component":"Runtime","kind":"System"}'::jsonb, ${Str.repeat(64)("c")}, ${Str.repeat(64)("f")},
              '{"confidence":0.95,"proposals":[]}'::jsonb, '{}'::jsonb, '{}'::jsonb,
              1001, 1001, NULL, 'EpistemicContradictionCandidate',
              'epistemic_contradiction_candidate_aduplicate'
            )
          `);
          expect(NodeUtil.inspect(duplicateCandidate, { depth: 10 })).toContain(
            "epistemic_contradiction_candidate_org_key_unique_idx"
          );

          const duplicateReceipt = yield* Effect.flip(sql`
            INSERT INTO epistemic_contradiction_receipt (
              created_at, created_by_principal, org_id, row_version, schema_version, source,
              updated_at, updated_by_principal, candidate_id, receipt_key, received_at,
              received_by, entity_type, public_id
            ) VALUES (
              1001, '{"component":"Runtime","kind":"System"}'::jsonb, 1, 1, '0.0.0', 'System',
              1001, '{"component":"Runtime","kind":"System"}'::jsonb, ${candidateId}, ${Str.repeat(64)("e")}, 1001,
              '{"component":"Runtime","kind":"System"}'::jsonb, 'EpistemicContradictionReceipt',
              'epistemic_contradiction_receipt_aduplicate'
            )
          `);
          expect(NodeUtil.inspect(duplicateReceipt, { depth: 10 })).toContain(
            "epistemic_contradiction_receipt_org_id_receipt_key_unique_idx"
          );

          const secondOrganizationCandidateRows = yield* SqlSchema.findAll({
            Request: S.Void,
            Result: CandidateIdRow,
            execute: () => sql`
              INSERT INTO epistemic_contradiction_candidate (
                created_at, created_by_principal, org_id, row_version, schema_version, source,
                updated_at, updated_by_principal, candidate_key, candidate_digest, assessment,
                match_basis, belief_pair, recorded_at, valid_from, valid_to, entity_type, public_id
              ) VALUES (
                1001, '{"component":"Runtime","kind":"System"}'::jsonb, 2, 1, '0.0.0', 'System',
                1001, '{"component":"Runtime","kind":"System"}'::jsonb, ${Str.repeat(64)("c")}, ${Str.repeat(64)("3")},
                '{"confidence":0.95,"proposals":[]}'::jsonb, '{}'::jsonb, '{}'::jsonb,
                1001, 1001, NULL, 'EpistemicContradictionCandidate',
                'epistemic_contradiction_candidate_aorg2migrationproof'
              )
              RETURNING id
            `,
          })();
          const secondOrganizationCandidateId = yield* pipe(
            secondOrganizationCandidateRows,
            A.head,
            O.match({
              onNone: () => Effect.die("expected the second-organization contradiction candidate seed row"),
              onSome: (row) => Effect.succeed(row.id),
            })
          );
          yield* sql`
            INSERT INTO epistemic_contradiction_receipt (
              created_at, created_by_principal, org_id, row_version, schema_version, source,
              updated_at, updated_by_principal, candidate_id, receipt_key, received_at,
              received_by, entity_type, public_id
            ) VALUES (
              1001, '{"component":"Runtime","kind":"System"}'::jsonb, 2, 1, '0.0.0', 'System',
              1001, '{"component":"Runtime","kind":"System"}'::jsonb, ${secondOrganizationCandidateId},
              ${Str.repeat(64)("e")}, 1001,
              '{"component":"Runtime","kind":"System"}'::jsonb, 'EpistemicContradictionReceipt',
              'epistemic_contradiction_receipt_aorg2migrationproof'
            )
          `;
          const scopedReceiptRows = yield* SqlSchema.findAll({
            Request: S.Void,
            Result: S.Struct({ orgId: S.Finite }),
            execute: () => sql`
              SELECT org_id AS "orgId"
              FROM epistemic_contradiction_receipt
              WHERE receipt_key = ${Str.repeat(64)("e")}
              ORDER BY org_id
            `,
          })();
          expect(A.map(scopedReceiptRows, (row) => row.orgId)).toEqual([1, 2]);

          const wrongOrgReceipt = yield* Effect.flip(sql`
            INSERT INTO epistemic_contradiction_receipt (
              created_at, created_by_principal, org_id, row_version, schema_version, source,
              updated_at, updated_by_principal, candidate_id, receipt_key, received_at,
              received_by, entity_type, public_id
            ) VALUES (
              1001, '{"component":"Runtime","kind":"System"}'::jsonb, 2, 1, '0.0.0', 'System',
              1001, '{"component":"Runtime","kind":"System"}'::jsonb, ${candidateId}, ${Str.repeat(64)("a")}, 1001,
              '{"component":"Runtime","kind":"System"}'::jsonb, 'EpistemicContradictionReceipt',
              'epistemic_contradiction_receipt_awrongorg'
            )
          `);
          expect(NodeUtil.inspect(wrongOrgReceipt, { depth: 10 })).toContain(
            "epistemic_contradiction_receipt_candidate_fk"
          );

          const wrongOrgDisposition = yield* Effect.flip(sql`
            INSERT INTO epistemic_contradiction_disposition (
              created_at, created_by_principal, org_id, row_version, schema_version, source,
              updated_at, updated_by_principal, candidate_id, decision, resolved_at,
              resolved_by, entity_type, public_id
            ) VALUES (
              1002, '{"component":"Runtime","kind":"System"}'::jsonb, 2, 1, '0.0.0', 'System',
              1002, '{"component":"Runtime","kind":"System"}'::jsonb, ${candidateId},
              '{"reason":"wrong org","status":"rejected"}'::jsonb, 1002,
              '{"component":"Runtime","kind":"System"}'::jsonb, 'EpistemicContradictionDisposition',
              'epistemic_contradiction_disposition_awrongorg'
            )
          `);
          expect(NodeUtil.inspect(wrongOrgDisposition, { depth: 10 })).toContain(
            "epistemic_contradiction_disposition_candidate_fk"
          );

          const missingDispositionStatus = yield* Effect.flip(sql`
            INSERT INTO epistemic_contradiction_disposition (
              created_at, created_by_principal, org_id, row_version, schema_version, source,
              updated_at, updated_by_principal, candidate_id, decision, resolved_at,
              resolved_by, entity_type, public_id
            ) VALUES (
              1002, '{"component":"Runtime","kind":"System"}'::jsonb, 1, 1, '0.0.0', 'System',
              1002, '{"component":"Runtime","kind":"System"}'::jsonb, ${candidateId},
              '{"reason":"missing status"}'::jsonb, 1002,
              '{"component":"Runtime","kind":"System"}'::jsonb, 'EpistemicContradictionDisposition',
              'epistemic_contradiction_disposition_amissingstatus'
            )
          `);
          expect(NodeUtil.inspect(missingDispositionStatus, { depth: 10 })).toContain(
            "epistemic_contradiction_disposition_decision_valid"
          );

          const missingRejectedReason = yield* Effect.flip(sql`
            INSERT INTO epistemic_contradiction_disposition (
              created_at, created_by_principal, org_id, row_version, schema_version, source,
              updated_at, updated_by_principal, candidate_id, decision, resolved_at,
              resolved_by, entity_type, public_id
            ) VALUES (
              1002, '{"component":"Runtime","kind":"System"}'::jsonb, 1, 1, '0.0.0', 'System',
              1002, '{"component":"Runtime","kind":"System"}'::jsonb, ${candidateId},
              '{"status":"rejected"}'::jsonb, 1002,
              '{"component":"Runtime","kind":"System"}'::jsonb, 'EpistemicContradictionDisposition',
              'epistemic_contradiction_disposition_amissingreason'
            )
          `);
          expect(NodeUtil.inspect(missingRejectedReason, { depth: 10 })).toContain(
            "epistemic_contradiction_disposition_decision_valid"
          );

          const incompleteSupersession = yield* Effect.flip(sql`
            INSERT INTO epistemic_contradiction_disposition (
              created_at, created_by_principal, org_id, row_version, schema_version, source,
              updated_at, updated_by_principal, candidate_id, decision, resolved_at,
              resolved_by, entity_type, public_id
            ) VALUES (
              1002, '{"component":"Runtime","kind":"System"}'::jsonb, 1, 1, '0.0.0', 'System',
              1002, '{"component":"Runtime","kind":"System"}'::jsonb, ${candidateId},
              '{"reason":"missing authority identifiers","status":"superseded"}'::jsonb, 1002,
              '{"component":"Runtime","kind":"System"}'::jsonb, 'EpistemicContradictionDisposition',
              'epistemic_contradiction_disposition_aincompletesupersession'
            )
          `);
          expect(NodeUtil.inspect(incompleteSupersession, { depth: 10 })).toContain(
            "epistemic_contradiction_disposition_decision_valid"
          );

          const ecmascriptWhitespaceReason = yield* Effect.flip(sql`
            INSERT INTO epistemic_contradiction_disposition (
              created_at, created_by_principal, org_id, row_version, schema_version, source,
              updated_at, updated_by_principal, candidate_id, decision, resolved_at,
              resolved_by, entity_type, public_id
            ) VALUES (
              1002, '{"component":"Runtime","kind":"System"}'::jsonb, 1, 1, '0.0.0', 'System',
              1002, '{"component":"Runtime","kind":"System"}'::jsonb, ${candidateId},
              jsonb_build_object(
                'reason', ${"\u00a0\u1680\u2007\u2028\u2029\u202f\u205f\u3000\ufeff"}::text,
                'status', 'rejected'
              ), 1002,
              '{"component":"Runtime","kind":"System"}'::jsonb, 'EpistemicContradictionDisposition',
              'epistemic_contradiction_disposition_aecmascriptwhitespace'
            )
          `);
          expect(NodeUtil.inspect(ecmascriptWhitespaceReason, { depth: 10 })).toContain(
            "epistemic_contradiction_disposition_decision_valid"
          );

          yield* sql`
            INSERT INTO epistemic_contradiction_disposition (
              created_at, created_by_principal, org_id, row_version, schema_version, source,
              updated_at, updated_by_principal, candidate_id, decision, resolved_at,
              resolved_by, entity_type, public_id
            ) VALUES (
              1002, '{"component":"Runtime","kind":"System"}'::jsonb, 2, 1, '0.0.0', 'System',
              1002, '{"component":"Runtime","kind":"System"}'::jsonb, ${secondOrganizationCandidateId},
              jsonb_build_object('reason', ${Str.repeat(1_000)("😀")}::text, 'status', 'rejected'), 1002,
              '{"component":"Runtime","kind":"System"}'::jsonb, 'EpistemicContradictionDisposition',
              'epistemic_contradiction_disposition_autf16boundary'
            )
          `;

          const oversizedUtf16DispositionReason = yield* Effect.flip(sql`
            INSERT INTO epistemic_contradiction_disposition (
              created_at, created_by_principal, org_id, row_version, schema_version, source,
              updated_at, updated_by_principal, candidate_id, decision, resolved_at,
              resolved_by, entity_type, public_id
            ) VALUES (
              1002, '{"component":"Runtime","kind":"System"}'::jsonb, 1, 1, '0.0.0', 'System',
              1002, '{"component":"Runtime","kind":"System"}'::jsonb, ${candidateId},
              jsonb_build_object('reason', ${Str.repeat(1_001)("😀")}::text, 'status', 'rejected'), 1002,
              '{"component":"Runtime","kind":"System"}'::jsonb, 'EpistemicContradictionDisposition',
              'epistemic_contradiction_disposition_aoversizedutf16reason'
            )
          `);
          expect(NodeUtil.inspect(oversizedUtf16DispositionReason, { depth: 10 })).toContain(
            "epistemic_contradiction_disposition_decision_valid"
          );

          const oversizedDispositionReason = yield* Effect.flip(sql`
            INSERT INTO epistemic_contradiction_disposition (
              created_at, created_by_principal, org_id, row_version, schema_version, source,
              updated_at, updated_by_principal, candidate_id, decision, resolved_at,
              resolved_by, entity_type, public_id
            ) VALUES (
              1002, '{"component":"Runtime","kind":"System"}'::jsonb, 1, 1, '0.0.0', 'System',
              1002, '{"component":"Runtime","kind":"System"}'::jsonb, ${candidateId},
              jsonb_build_object('reason', ${Str.repeat(2_001)("x")}::text, 'status', 'rejected'), 1002,
              '{"component":"Runtime","kind":"System"}'::jsonb, 'EpistemicContradictionDisposition',
              'epistemic_contradiction_disposition_aoversizedreason'
            )
          `);
          expect(NodeUtil.inspect(oversizedDispositionReason, { depth: 10 })).toContain(
            "epistemic_contradiction_disposition_decision_valid"
          );

          yield* sql`
            INSERT INTO epistemic_contradiction_disposition (
              created_at, created_by_principal, org_id, row_version, schema_version, source,
              updated_at, updated_by_principal, candidate_id, decision, resolved_at,
              resolved_by, entity_type, public_id
            ) VALUES (
              1000, '{"component":"Runtime","kind":"System"}'::jsonb, 1, 1, '0.0.0', 'System',
              1000, '{"component":"Runtime","kind":"System"}'::jsonb, ${candidateId},
              '{"reason":"migration proof","status":"rejected"}'::jsonb, 1000,
              '{"component":"Runtime","kind":"System"}'::jsonb, 'EpistemicContradictionDisposition',
              'epistemic_contradiction_disposition_amigrationproof'
            )
          `;
          const duplicateDisposition = yield* Effect.flip(sql`
            INSERT INTO epistemic_contradiction_disposition (
              created_at, created_by_principal, org_id, row_version, schema_version, source,
              updated_at, updated_by_principal, candidate_id, decision, resolved_at,
              resolved_by, entity_type, public_id
            ) VALUES (
              1001, '{"component":"Runtime","kind":"System"}'::jsonb, 1, 1, '0.0.0', 'System',
              1001, '{"component":"Runtime","kind":"System"}'::jsonb, ${candidateId},
              '{"reason":"duplicate","status":"rejected"}'::jsonb, 1001,
              '{"component":"Runtime","kind":"System"}'::jsonb, 'EpistemicContradictionDisposition',
              'epistemic_contradiction_disposition_aduplicate'
            )
          `);
          expect(NodeUtil.inspect(duplicateDisposition, { depth: 10 })).toContain(
            "epistemic_contradiction_disposition_candidate_id_unique_idx"
          );

          const malformedCandidateKey = yield* Effect.flip(sql`
            INSERT INTO epistemic_contradiction_candidate (
              created_at, created_by_principal, org_id, row_version, schema_version, source,
              updated_at, updated_by_principal, candidate_key, candidate_digest, assessment,
              match_basis, belief_pair, recorded_at, valid_from, valid_to, entity_type, public_id
            ) VALUES (
              1003, '{"component":"Runtime","kind":"System"}'::jsonb, 1, 1, '0.0.0', 'System',
              1003, '{"component":"Runtime","kind":"System"}'::jsonb, 'not-a-digest', ${Str.repeat(64)("b")},
              '{"confidence":0.95,"proposals":[]}'::jsonb, '{}'::jsonb, '{}'::jsonb,
              1003, 1003, NULL, 'EpistemicContradictionCandidate',
              'epistemic_contradiction_candidate_abadkey'
            )
          `);
          expect(NodeUtil.inspect(malformedCandidateKey, { depth: 10 })).toContain(
            "epistemic_contradiction_candidate_key_sha256"
          );

          const malformedCandidateDigest = yield* Effect.flip(sql`
            INSERT INTO epistemic_contradiction_candidate (
              created_at, created_by_principal, org_id, row_version, schema_version, source,
              updated_at, updated_by_principal, candidate_key, candidate_digest, assessment,
              match_basis, belief_pair, recorded_at, valid_from, valid_to, entity_type, public_id
            ) VALUES (
              1004, '{"component":"Runtime","kind":"System"}'::jsonb, 1, 1, '0.0.0', 'System',
              1004, '{"component":"Runtime","kind":"System"}'::jsonb, ${Str.repeat(64)("1")}, 'not-a-digest',
              '{"confidence":0.95,"proposals":[]}'::jsonb, '{}'::jsonb, '{}'::jsonb,
              1004, 1004, NULL, 'EpistemicContradictionCandidate',
              'epistemic_contradiction_candidate_abaddigest'
            )
          `);
          expect(NodeUtil.inspect(malformedCandidateDigest, { depth: 10 })).toContain(
            "epistemic_contradiction_candidate_digest_sha256"
          );

          const malformedReceiptKey = yield* Effect.flip(sql`
            INSERT INTO epistemic_contradiction_receipt (
              created_at, created_by_principal, org_id, row_version, schema_version, source,
              updated_at, updated_by_principal, candidate_id, receipt_key, received_at,
              received_by, entity_type, public_id
            ) VALUES (
              1005, '{"component":"Runtime","kind":"System"}'::jsonb, 1, 1, '0.0.0', 'System',
              1005, '{"component":"Runtime","kind":"System"}'::jsonb, ${candidateId}, 'not-a-digest', 1005,
              '{"component":"Runtime","kind":"System"}'::jsonb, 'EpistemicContradictionReceipt',
              'epistemic_contradiction_receipt_abadkey'
            )
          `);
          expect(NodeUtil.inspect(malformedReceiptKey, { depth: 10 })).toContain(
            "epistemic_contradiction_receipt_key_sha256"
          );

          const mutations = [
            sql`UPDATE epistemic_contradiction_candidate SET source = 'User' WHERE id = ${candidateId}`,
            sql`DELETE FROM epistemic_contradiction_candidate WHERE id = ${candidateId}`,
            sql`TRUNCATE epistemic_contradiction_candidate CASCADE`,
            sql`UPDATE epistemic_contradiction_receipt SET source = 'User' WHERE candidate_id = ${candidateId}`,
            sql`DELETE FROM epistemic_contradiction_receipt WHERE candidate_id = ${candidateId}`,
            sql`TRUNCATE epistemic_contradiction_receipt`,
            sql`UPDATE epistemic_contradiction_disposition SET source = 'User' WHERE candidate_id = ${candidateId}`,
            sql`DELETE FROM epistemic_contradiction_disposition WHERE candidate_id = ${candidateId}`,
            sql`TRUNCATE epistemic_contradiction_disposition`,
          ];
          const mutationFailures = yield* Effect.forEach(
            mutations,
            (mutation) => Effect.map(Effect.flip(mutation), (failure) => NodeUtil.inspect(failure, { depth: 10 })),
            { concurrency: 1 }
          );
          pipe(A.every(mutationFailures, Str.includes("append-only")), assertTrue);
        }),
        120_000
      );
    });
  });
}
