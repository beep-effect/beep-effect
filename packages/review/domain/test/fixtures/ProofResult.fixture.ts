import * as A from "effect/Array"

import * as Prove from "@alchemy.run/domain/Prove"

/**
 * Keep proof outcomes and checked paths without including solver inputs in test reports.
 *
 * @category testing
 */
export const proofResult = (proof: Prove.Report) => ({
  model: proof.aggregate,
  engine: "Prove.report",
  proved: Prove.proved(proof),
  commands: A.map(proof.commands, ({command, paths, schema}) => ({command, paths, schema: schema._tag})),
  invariants: A.map(proof.invariants, (rule) => rule.name),
  transitions: A.map(proof.transitions, (rule) => rule.name)
})
