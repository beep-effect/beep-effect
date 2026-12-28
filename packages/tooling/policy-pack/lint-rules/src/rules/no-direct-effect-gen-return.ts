/**
 * Oxlint rule reporting functions and methods that directly return `Effect.gen(...)`.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { defineRule } from "@oxlint/plugins";
import * as A from "effect/Array";
import * as O from "effect/Option";
import { getPropertyName, identifierName, unwrapExpression, unwrapMemberExpression } from "./utils.ts";
import type { ESTree } from "@oxlint/plugins";
import type { MaybeNode } from "./utils.ts";

type FunctionNode = ESTree.ArrowFunctionExpression | ESTree.Function;

const isEffectCall = (node: MaybeNode, members: ReadonlyArray<string>): boolean =>
  O.exists(
    unwrapExpression(node),
    (call) =>
      call.type === "CallExpression" &&
      O.exists(
        unwrapMemberExpression(call.callee),
        ({ object, property }) =>
          O.contains(O.flatMap(object, identifierName), "Effect") &&
          O.exists(getPropertyName(property), (name) => A.contains(members, name))
      )
  );

const isFunctionNode = (node: ESTree.Node): node is FunctionNode =>
  node.type === "ArrowFunctionExpression" || node.type === "FunctionDeclaration" || node.type === "FunctionExpression";

const enclosingFunction = (node: ESTree.Node): O.Option<FunctionNode> => {
  if (isFunctionNode(node)) return O.some(node);
  return node.parent === null ? O.none() : enclosingFunction(node.parent);
};

const isAccessor = ({ parent }: FunctionNode): boolean =>
  (parent.type === "MethodDefinition" || parent.type === "Property") &&
  (parent.kind === "get" || parent.kind === "set");

const isEffectFnBody = ({ parent }: FunctionNode): boolean =>
  parent.type === "CallExpression" &&
  A.some([parent, parent.callee], (constructor) => isEffectCall(constructor, ["fn", "fnUntraced"]));

/**
 * Oxlint rule that refuses a function, callback or method whose returned value is `Effect.gen(...)`.
 *
 * **Details**
 *
 * The type checker's `effectFnOpportunity` covers named functions with one return. This rule also
 * covers methods, callbacks, curried functions and a return after other statements. Generators,
 * accessors and the bodies passed to `Effect.fn` or `Effect.fnUntraced` are allowed.
 *
 * **Example** (Read the rule description)
 *
 * ```ts
 * import { strictEqual } from "node:assert/strict"
 * import plugin from "@beep/lint-rules/oxlint"
 *
 * const description = plugin.rules["no-direct-effect-gen-return"]?.meta?.docs?.description
 *
 * strictEqual(description, "Disallow functions that directly return Effect.gen")
 * ```
 *
 * @category tools
 * @since 0.0.0
 */
export default defineRule({
  meta: {
    type: "problem",
    docs: { description: "Disallow functions that directly return Effect.gen" },
  },
  create(context) {
    const check = (owner: FunctionNode, returned: MaybeNode): void => {
      if (!isEffectCall(returned, ["gen"]) || owner.generator || isAccessor(owner) || isEffectFnBody(owner)) return;
      context.report({
        node: owner,
        message: 'Build a reusable function with Effect.fn("name") or Effect.fnUntraced, not with Effect.gen.',
      });
    };

    return {
      ArrowFunctionExpression(node) {
        if (node.body.type !== "BlockStatement") check(node, node.body);
      },
      ReturnStatement(node) {
        O.map(enclosingFunction(node), (owner) => check(owner, node.argument));
      },
    };
  },
});
