/**
 * Oxlint rule for the `effect` barrel references that the native `no-restricted-imports` does not read:
 * `import("effect")` types and `require("effect")` calls.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { defineRule } from "@oxlint/plugins";
import * as O from "effect/Option";
import { identifierName, literalStringValue } from "./utils.ts";
import type { MaybeNode } from "./utils.ts";

const EFFECT_BARREL = /^effect(?:\/[a-z][a-z-]*)*$/u;

const MESSAGE = 'Import the module itself, such as "effect/Effect" or "effect/http/HttpClient".';

const namesEffectBarrel = (source: MaybeNode): boolean =>
  O.exists(literalStringValue(source), (specifier) => EFFECT_BARREL.test(specifier));

/**
 * Oxlint rule that refuses the root and folder barrels of `effect` in import types and `require` calls.
 *
 * **Example** (Read the rule description)
 *
 * ```ts
 * import { strictEqual } from "node:assert/strict"
 * import plugin from "@beep/lint-rules/oxlint"
 *
 * const description = plugin.rules["no-effect-barrel-reference"]?.meta?.docs?.description
 *
 * strictEqual(description, "Disallow effect barrels in import types and require calls")
 * ```
 *
 * @category tools
 * @since 0.0.0
 */
export default defineRule({
  meta: {
    type: "problem",
    docs: { description: "Disallow effect barrels in import types and require calls" },
  },
  create(context) {
    return {
      TSImportType(node) {
        if (namesEffectBarrel(node.source)) context.report({ node, message: MESSAGE });
      },
      CallExpression(node) {
        if (O.contains(identifierName(node.callee), "require") && namesEffectBarrel(node.arguments[0])) {
          context.report({ node, message: MESSAGE });
        }
      },
    };
  },
});
