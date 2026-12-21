import {
  Capability,
  CapabilityGrant,
  checkGrant,
  covers,
  GrantTerms,
  inForce,
  MissingGrant,
  Need,
  ResourceScope,
  widens,
} from "@beep/shared-domain/authority/Grant";
import { CapabilityId, DelegationId, GrantId } from "@beep/shared-domain/authority/Ids";
import {
  Cause,
  extend,
  Hop,
  Invocation,
  Provenance,
  provenanceOf,
  Relayer,
  Root,
} from "@beep/shared-domain/authority/Invocation";
import { EntityIdValue } from "@beep/shared-domain/entity/EntityId";
import { EntityRef, EntityType } from "@beep/shared-domain/entity/EntityRef";
import { AgentPrincipal, UserPrincipal } from "@beep/shared-domain/entity/Principal";
import { ActivityId, AgentId, AgentVersionId, OrganizationId, UserId } from "@beep/shared-domain/identity/Shared";
import { it } from "@beep/test-runner";
import { fcRuns } from "@beep/test-utils";
import { assert, describe } from "@effect/vitest";
import { assertFailure, assertNone, assertSuccess } from "@effect/vitest/utils";
import * as A from "effect/Array";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as O from "effect/Option";
import * as Result from "effect/Result";
import * as S from "effect/Schema";

const ProvenanceJson = S.fromJsonString(Provenance);
const encodeProvenanceJson = S.encodeEffect(ProvenanceJson);
const decodeProvenanceJson = S.decodeEffect(ProvenanceJson);
const equivalentProvenance = S.toEquivalence(Provenance);

const principal = UserPrincipal.make({ userId: UserId.make(1) });
const otherPrincipal = UserPrincipal.make({ userId: UserId.make(2) });
const agent = AgentPrincipal.make({
  agentId: AgentId.make(1),
  agentVersionId: AgentVersionId.make(1),
  onBehalfOfUserId: UserId.make(1),
  onBehalfOfTeamId: O.none(),
});
const org = ResourceScope.cases.Org.make({ org: OrganizationId.make(1) });
const otherOrg = ResourceScope.cases.Org.make({ org: OrganizationId.make(2) });
const claim = ResourceScope.cases.Record.make({
  org: org.org,
  record: EntityRef.make({ entityType: EntityType.make("Claim"), id: EntityIdValue.make(1) }),
});
const otherClaim = ResourceScope.cases.Record.make({
  org: org.org,
  record: EntityRef.make({ entityType: EntityType.make("Claim"), id: EntityIdValue.make(2) }),
});
const partySameId = ResourceScope.cases.Record.make({
  org: org.org,
  record: EntityRef.make({ entityType: EntityType.make("Party"), id: EntityIdValue.make(1) }),
});
const capability = Capability.make({
  id: CapabilityId.make("party.review"),
  operations: ["AcceptClaim", "RetractClaim"],
  description: "Review claims",
});
const at = DateTime.makeUnsafe(1000);
const deadline = DateTime.makeUnsafe(2000);
const grant = CapabilityGrant.make({
  grant: GrantId.make(1),
  delegation: O.none(),
  principal,
  capability: capability.id,
  operations: O.none(),
  resource: org,
  expiresAt: O.some(deadline),
});
const terms = GrantTerms.make(grant);
const need = Need.make({ principal, capability, operation: "AcceptClaim", resource: claim, at });
const root = Root.cases.Human.make({ principal });
const admitted = Invocation.make({ root, onBehalfOf: principal, grants: [grant], chain: [] });
const hop = Hop.make({
  by: Relayer.cases.Process.make({ process: "ReviewPolicy" }),
  cause: Cause.cases.Event.make({ stream: "Claim/1", seq: 1, event: "ClaimProposed" }),
});

const assertMissing = (grants: ReadonlyArray<CapabilityGrant>, wanted: Need = need) => {
  const result = checkGrant(grants, wanted);
  assertFailure(result, MissingGrant.make({ capability: wanted.capability.id, operation: wanted.operation }));
};

describe("Authority kernel coverage stories", () => {
  it("an organization covers only itself and typed records in that organization", () => {
    assert.isTrue(covers(org, org));
    assert.isTrue(covers(org, claim));
    assert.isTrue(covers(claim, claim));
    assert.isTrue(covers(claim)(org));
    assert.isFalse(covers(org, otherOrg));
    assert.isFalse(covers(org, ResourceScope.cases.Record.make({ org: otherOrg.org, record: claim.record })));
    assert.isFalse(covers(claim, org));
    assert.isFalse(covers(claim, otherClaim));
    assert.isFalse(covers(claim, partySameId));
  });

  it("a grant permits only operations declared by its capability for its represented principal", () => {
    assertSuccess(checkGrant([grant], need).pipe(Result.map(({ grant }) => grant)), grant.grant);
    assertSuccess(checkGrant(need)([grant]), grant);
    assertSuccess(
      checkGrant([CapabilityGrant.make({ ...grant, operations: O.some(["AcceptClaim"]) })], need).pipe(
        Result.map(({ grant }) => grant)
      ),
      grant.grant
    );
    assertMissing([]);
    assertMissing([CapabilityGrant.make({ ...grant, principal: otherPrincipal })]);
    assertMissing([CapabilityGrant.make({ ...grant, capability: CapabilityId.make("party.edit") })]);
    assertMissing([grant], Need.make({ ...need, operation: "DeleteClaim" }));
    assertMissing(
      [CapabilityGrant.make({ ...grant, operations: O.some(["DeleteClaim"]) })],
      Need.make({ ...need, operation: "DeleteClaim" })
    );
    assertMissing([CapabilityGrant.make({ ...grant, operations: O.some(["RetractClaim"]) })]);
    assertMissing([CapabilityGrant.make({ ...grant, operations: O.some([]) })]);
    assertMissing([CapabilityGrant.make({ ...grant, resource: otherOrg })]);
    assertMissing([CapabilityGrant.make({ ...grant, resource: otherClaim })]);
    assertMissing([CapabilityGrant.make({ ...grant, resource: partySameId })]);
  });

  it("a later valid grant covers a need even if the first grant does not", () => {
    const wrong = CapabilityGrant.make({ ...grant, operations: O.some([]) });
    const result = checkGrant([wrong, grant], need);
    assertSuccess(result.pipe(Result.map(({ grant }) => grant)), grant.grant);
    if (Result.isSuccess(result)) assert.strictEqual(result.success, grant);
  });

  it("partial grants cannot be combined to invent one covering grant", () => {
    const operationOnly = CapabilityGrant.make({ ...grant, resource: otherOrg });
    const resourceOnly = CapabilityGrant.make({ ...grant, operations: O.some(["RetractClaim"]) });
    assertMissing([operationOnly, resourceOnly]);
  });

  it.effect(
    "grant wire terms retain numeric current ids, null semantics and expiresAt milliseconds",
    Effect.fnUntraced(function* () {
      const encoded = yield* S.encodeEffect(GrantTerms)(terms);
      assert.deepStrictEqual(encoded, {
        principal: { kind: "User", userId: 1 },
        capability: "party.review",
        operations: null,
        resource: { _tag: "Org", org: 1 },
        expiresAt: 2000,
      });
      const decoded = yield* S.decodeEffect(GrantTerms)(encoded);
      assert.isTrue(S.toEquivalence(GrantTerms)(decoded, terms));
      assertNone(S.decodeUnknownOption(CapabilityGrant)({ ...encoded, grant: "g_1", delegation: null }));
      assertNone(S.decodeOption(CapabilityGrant)({ ...encoded, grant: 0, delegation: null }));
      assertNone(S.decodeOption(GrantTerms)({ ...encoded, operations: [""] }));
    })
  );

  it("expiry is exclusive and an absent expiry imposes no deadline", () => {
    assert.isTrue(inForce(grant, at));
    assert.isFalse(inForce(grant, deadline));
    assert.isFalse(inForce(deadline)(grant));
    assert.isFalse(inForce(grant, DateTime.makeUnsafe(2001)));
    assertMissing([grant], Need.make({ ...need, at: deadline }));
    assertMissing([grant], Need.make({ ...need, at: DateTime.makeUnsafe(2001) }));
    assertSuccess(
      checkGrant(
        [CapabilityGrant.make({ ...grant, expiresAt: O.none() })],
        Need.make({ ...need, at: DateTime.makeUnsafe(9999) })
      ).pipe(Result.map(({ grant }) => grant)),
      grant.grant
    );
  });

  it("narrowing allows fewer operations, one record and an earlier or equal expiry", () => {
    assertNone(widens(terms, terms));
    assertNone(widens(terms)(terms));
    assertNone(
      widens(
        terms,
        GrantTerms.make({ ...terms, operations: O.some(["AcceptClaim"]), resource: claim, expiresAt: O.some(at) })
      )
    );
    assertNone(widens(terms, GrantTerms.make({ ...terms, operations: O.some([]) })));
    const named = GrantTerms.make({ ...terms, operations: O.some(["AcceptClaim", "RetractClaim"]) });
    assertNone(widens(named, GrantTerms.make({ ...named, operations: O.some(["AcceptClaim"]) })));
    assertNone(widens(named, GrantTerms.make({ ...named, operations: O.some([]) })));
    assertNone(widens(GrantTerms.make({ ...terms, expiresAt: O.none() }), terms));
  });

  it("narrowing rejects every widening dimension, including restoring unrestricted operations or expiry", () => {
    assert.deepStrictEqual(
      widens(terms, GrantTerms.make({ ...terms, principal: otherPrincipal })),
      O.some("principal")
    );
    assert.deepStrictEqual(
      widens(terms, GrantTerms.make({ ...terms, capability: CapabilityId.make("party.edit") })),
      O.some("capability")
    );
    const limited = GrantTerms.make({ ...terms, operations: O.some(["AcceptClaim"]), resource: claim });
    assert.deepStrictEqual(
      widens(limited, GrantTerms.make({ ...limited, operations: O.none() })),
      O.some("operations")
    );
    assert.deepStrictEqual(
      widens(limited, GrantTerms.make({ ...limited, operations: O.some(["RetractClaim"]) })),
      O.some("operations")
    );
    assert.deepStrictEqual(widens(limited, GrantTerms.make({ ...limited, resource: org })), O.some("resource"));
    assert.deepStrictEqual(widens(terms, GrantTerms.make({ ...terms, resource: otherOrg })), O.some("resource"));
    assert.deepStrictEqual(widens(terms, GrantTerms.make({ ...terms, expiresAt: O.none() })), O.some("expiresAt"));
    assert.deepStrictEqual(
      widens(terms, GrantTerms.make({ ...terms, expiresAt: O.some(DateTime.makeUnsafe(2001)) })),
      O.some("expiresAt")
    );
  });
});

describe("Authority kernel provenance stories", () => {
  it.effect.prop(
    "round-trips the root, principal, grant references and causal chain through JSON",
    [Provenance],
    Effect.fnUntraced(function* ([fields]) {
      const provenance = Provenance.make(fields);
      const json = yield* encodeProvenanceJson(provenance);
      const restored = yield* decodeProvenanceJson(json);
      assert.isTrue(equivalentProvenance(provenance, restored));
      if (A.isReadonlyArrayNonEmpty(restored.grants)) assert.isFalse(S.is(Invocation)(restored));
    }),
    { arbitrary: fcRuns(25) }
  );

  it.effect(
    "serialized event provenance has exactly ids and causal evidence, with no grant terms",
    Effect.fnUntraced(function* () {
      const delegated = CapabilityGrant.make({ ...grant, delegation: DelegationId.makeOption(2) });
      const invocation = Invocation.make({ ...admitted, grants: [delegated, grant], chain: [hop] });
      const provenance = provenanceOf(invocation);
      const encoded = yield* S.encodeEffect(Provenance)(provenance);
      assert.deepStrictEqual(encoded, {
        root: { _tag: "Human", principal: { kind: "User", userId: 1 } },
        onBehalfOf: { kind: "User", userId: 1 },
        grants: [
          { grant: 1, delegation: 2 },
          { grant: 1, delegation: null },
        ],
        chain: [
          {
            by: { _tag: "Process", process: "ReviewPolicy" },
            cause: { _tag: "Event", stream: "Claim/1", seq: 1, event: "ClaimProposed" },
          },
        ],
      });
      const json = yield* encodeProvenanceJson(provenance);
      const restored = yield* decodeProvenanceJson(json);
      const reencoded = yield* S.encodeEffect(Provenance)(restored);
      assert.deepStrictEqual(reencoded, encoded);
      assert.isFalse(S.is(Invocation)(restored));
      const contaminated = { ...provenance, grants: [delegated] };
      const projected = yield* S.encodeUnknownEffect(Provenance)(contaminated);
      assert.deepStrictEqual(projected.grants, [{ grant: 1, delegation: 2 }]);
    })
  );

  it("relaying appends evidence and preserves the original root and grant references", () => {
    const provenance = provenanceOf(admitted);
    const relayed = extend(provenance, hop);
    assert.deepStrictEqual(extend(hop)(provenance), relayed);
    assert.deepStrictEqual(relayed.root, provenance.root);
    assert.deepStrictEqual(relayed.onBehalfOf, provenance.onBehalfOf);
    assert.deepStrictEqual(relayed.grants, provenance.grants);
    assert.deepStrictEqual(relayed.chain, [hop]);
    assert.deepStrictEqual(provenance.chain, []);
    assert.isFalse(S.is(Invocation)(relayed));
  });

  it.effect(
    "agent roots require a canonical agent, existing activity id and explicit accountable user",
    Effect.fnUntraced(function* () {
      const agentRoot = Root.cases.Agent.make({
        principal: agent,
        run: ActivityId.make(1),
        accountable: UserId.make(2),
      });
      assert.isTrue(S.is(Root)(agentRoot));
      assertNone(
        S.decodeUnknownOption(Root)({
          _tag: "Agent",
          principal: { agentId: 1, agentVersionId: 1, kind: "Agent", onBehalfOfUserId: 1 },
          run: 1,
        })
      );
      assertNone(S.decodeUnknownOption(Root)({ _tag: "Human", principal: { kind: "System", component: "Policy" } }));
      assertNone(S.decodeUnknownOption(Root)({ _tag: "Process", process: "Policy" }));
      assertNone(
        S.decodeUnknownOption(Root)({ _tag: "Agent", principal: { kind: "User", userId: 1 }, run: 1, accountable: 2 })
      );
      const encoded = yield* S.encodeEffect(Provenance)(
        Provenance.make({ root: agentRoot, onBehalfOf: principal, grants: [], chain: [] })
      );
      assert.strictEqual(encoded.root._tag, "Agent");
      assert.isTrue(A.isArray(encoded.grants));
    })
  );

  it("a fact hop names the producer fact while retaining the consuming record's authority", () => {
    const provenance = provenanceOf(admitted);
    const fact = Cause.cases.Fact.make({ producer: "party", contract: "ClaimAccepted", version: 1, fact: "fact-1" });
    const relayed = extend(
      provenance,
      Hop.make({ by: Relayer.cases.Process.make({ process: "ConsumerInbox" }), cause: fact })
    );
    assert.deepStrictEqual(relayed.root, provenance.root);
    assert.deepStrictEqual(relayed.onBehalfOf, provenance.onBehalfOf);
    assert.deepStrictEqual(relayed.grants, provenance.grants);
    assert.deepStrictEqual(relayed.chain, [
      Hop.make({ by: Relayer.cases.Process.make({ process: "ConsumerInbox" }), cause: fact }),
    ]);
    assert.isFalse(
      S.is(Cause)({ _tag: "Fact", producer: "party", contract: "ClaimAccepted", version: 0, fact: "fact-1" })
    );
  });
});
