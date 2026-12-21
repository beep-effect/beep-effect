/**
 * Write-time claim identity, separate from a node's physical Markdown placement.
 * @packageDocumentation
 * @since 0.0.0
 */
import { $AgentMemoryStoreId } from "@beep/identity/packages";
import { LiteralKit } from "@beep/schema";
import * as S from "effect/Schema";
import { ContentHash, isWellFormedText, NodeId, NodeKind, RevisionId } from "./NodeIdentity.models.ts";
import { ScipSymbol } from "./Scip.models.ts";

const $I = $AgentMemoryStoreId.create("WriteIdentity.models");

/**
 * **Example** (Inspect evidence modes)
 * ```ts
 * import { IdentityEvidenceKind } from "@beep/agent-memory-store"
 * console.log(IdentityEvidenceKind.is.operation("operation"))
 * ```
 * @category schemas
 * @since 0.0.0
 */
export const IdentityEvidenceKind = LiteralKit(["handle", "operation", "untracked"]).pipe(
  $I.annoteSchema("IdentityEvidenceKind", { description: "Authority for continuing a claim; untracked text has none." })
);
/**
 * @category type-level
 * @since 0.0.0
 */
export type IdentityEvidenceKind = typeof IdentityEvidenceKind.Type;

/**
 * **Example** (Create an untracked write)
 * ```ts
 * import { IdentityEvidence } from "@beep/agent-memory-store"
 * console.log(IdentityEvidence.cases.untracked.make({}).kind)
 * ```
 * @category schemas
 * @since 0.0.0
 */
export const IdentityEvidence = IdentityEvidenceKind.toTaggedUnion("kind")({
  handle: { nodeId: NodeId, revisionId: RevisionId },
  operation: { nodeId: NodeId, revisionId: RevisionId },
  untracked: {},
}).pipe(
  $I.annoteSchema("IdentityEvidence", {
    description: "Explicit handle or captured operation bound to a revision, or no continuation evidence.",
  })
);
/**
 * @category type-level
 * @since 0.0.0
 */
export type IdentityEvidence = typeof IdentityEvidence.Type;

/**
 * **Example** (Inspect candidate fields)
 * ```ts
 * import { IdentityNode } from "@beep/agent-memory-store"
 * console.log(IdentityNode.fields.kind)
 * ```
 * @category models
 * @since 0.0.0
 */
export class IdentityNode extends S.Opaque<IdentityNode, { readonly brand: unique symbol }>()(
  S.Struct({
    nodeId: NodeId,
    revisionId: RevisionId,
    kind: NodeKind,
    text: S.String.check(isWellFormedText),
    symbol: S.Option(ScipSymbol),
  }).pipe(
    $I.annoteSchema("IdentityNode", {
      description: "One live node offered to write-time identity resolution, never a prevalence count.",
    })
  )
) {}

const IdentityOutcome = LiteralKit(["continued", "deferred", "minted"]).pipe(
  $I.annoteSchema("IdentityOutcome", {
    description: "Continuation, exact tier-0 deferral, or a new claim with advisory candidate edges.",
  })
);
/**
 * **Details**
 * Physical nodes always keep their bytes and placement. Only a handle or an
 * operation transfers a claim. Exact text points to tier 0; symbol and text
 * similarity mint a new claim with candidate edges. Neither transfers a claim.
 * **Example** (Inspect a minted decision)
 * ```ts
 * import { WriteIdentity } from "@beep/agent-memory-store"
 * console.log(WriteIdentity.cases.minted.fields.candidates)
 * ```
 * @category schemas
 * @since 0.0.0
 */
export const WriteIdentity = IdentityOutcome.toTaggedUnion("outcome")({
  continued: { nodeId: NodeId, tier: S.Literals(["handle", "operation"]) },
  deferred: { nodeId: NodeId, targetNodeId: NodeId, contentHash: ContentHash },
  minted: { nodeId: NodeId, tier: S.Literals(["symbol", "similarity", "mint"]), candidates: S.Array(NodeId) },
}).pipe(
  $I.annoteSchema("WriteIdentity", {
    description: "Persisted write-time identity decision; similarity cannot encode claim transfer.",
  })
);
/**
 * @category type-level
 * @since 0.0.0
 */
export type WriteIdentity = typeof WriteIdentity.Type;
