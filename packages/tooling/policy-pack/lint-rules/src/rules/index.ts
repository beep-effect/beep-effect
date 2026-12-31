/**
 * Oxlint plugin registry aggregating the repo-local `beep` policy-pack rules.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { definePlugin } from "@oxlint/plugins"

import componentNames from "./component-names.ts"
import directionClasses from "./direction-classes.ts"
import { docsRule } from "./docs.ts"
import metricPlacement from "./metric-placement.ts"
import modelFileFolder from "./model-file-folder.ts"
import modelRoleExports from "./model-role-exports.ts"
import modelRoleImports from "./model-role-imports.ts"
import namespaceNodeImports from "./namespace-node-imports.ts"
import noCauseCoercion from "./no-cause-coercion.ts"
import noCauseSquash from "./no-cause-squash.ts"
import noComments from "./no-comments.ts"
import noDirectEffectGenReturn from "./no-direct-effect-gen-return.ts"
import { noDirectProcessIo } from "./no-direct-process-io.ts"
import noDroppedTracer from "./no-dropped-tracer.ts"
import noEffectBarrelReference from "./no-effect-barrel-reference.ts"
import noExportedDataTypeInDomain from "./no-exported-data-type-in-domain.ts"
import noGlobalProcessRuntime from "./no-global-process-runtime.ts"
import noInlineSchemaCompile from "./no-inline-schema-compile.ts"
import noInlineSuppression from "./no-inline-suppression.ts"
import noJsExtensionImports from "./no-js-extension-imports.ts"
import noManualEffectRuntimeInTests from "./no-manual-effect-runtime-in-tests.ts"
import noOpaqueInstanceFields from "./no-opaque-instance-fields.ts"
import noRecordKeyCount from "./no-record-key-count.ts"
import noStringDefect from "./no-string-defect.ts"
import noSwitch from "./no-switch.ts"
import noUncheckedConstruction from "./no-unchecked-construction.ts"
import noUnguardedScope from "./no-unguarded-scope.ts"

/**
 * **Example** (Confirm that the compatibility map is empty)
 *
 * ```ts
 * import { strictEqual } from "node:assert/strict"
 * import { MANUAL_EFFECT_RUNTIME_LEGACY_BASELINE } from "@beep/lint-rules/oxlint"
 * import * as HashMap from "effect/HashMap"
 *
 * strictEqual(HashMap.size(MANUAL_EFFECT_RUNTIME_LEGACY_BASELINE), 0)
 * ```
 *
 * @category configuration
 */
export { MANUAL_EFFECT_RUNTIME_LEGACY_BASELINE } from "./no-manual-effect-runtime-in-tests.ts"
/**
 * Re-exported import-binding model used by individual lint-rule helpers.
 *
 * **Example** (Classify a namespace binding)
 *
 * ```ts
 * import { strictEqual } from "node:assert/strict"
 * import { ImportBinding } from "@beep/lint-rules/oxlint"
 *
 * const binding = ImportBinding.cases.namespace.make({ local: "S" })
 *
 * strictEqual(ImportBinding.guards.namespace(binding), true)
 * strictEqual(binding.local, "S")
 * ```
 *
 * @category models
 */
export { ImportBinding } from "./utils.ts"

/**
 * Oxlint plugin that exposes the repo-local TypeScript policy rules under the
 * `beep` plugin namespace.
 *
 * **Example** (Verify plugin rule exports)
 *
 * ```ts
 * import { ok } from "node:assert/strict"
 * import plugin from "@beep/lint-rules/oxlint"
 *
 * ok(plugin.rules["no-inline-schema-compile"])
 * ok(plugin.rules["namespace-node-imports"])
 * ```
 *
 * @category tools
 */
export default definePlugin({
  meta: {
    name: "beep"
  },
  rules: {
    "component-names": componentNames,
    "direction-classes": directionClasses,
    "examples-last": docsRule("examples-last"),
    "model-file-folder": modelFileFolder,
    "model-role-exports": modelRoleExports,
    "model-role-imports": modelRoleImports,
    "namespace-node-imports": namespaceNodeImports,
    "no-comments": noComments,
    "no-unchecked-construction": noUncheckedConstruction,
    "no-direct-effect-gen-return": noDirectEffectGenReturn,
    "no-direct-process-io": noDirectProcessIo,
    "no-effect-barrel-reference": noEffectBarrelReference,
    "no-exported-data-type-in-domain": noExportedDataTypeInDomain,
    "no-global-process-runtime": noGlobalProcessRuntime,
    "no-inline-schema-compile": noInlineSchemaCompile,
    "metric-placement": metricPlacement,
    "no-cause-squash": noCauseSquash,
    "no-dropped-tracer": noDroppedTracer,
    "no-string-defect": noStringDefect,
    "no-switch": noSwitch,
    "no-inline-suppression": noInlineSuppression,
    "no-cause-coercion": noCauseCoercion,
    "no-record-key-count": noRecordKeyCount,
    "no-unguarded-scope": noUnguardedScope,
    "no-js-extension-imports": noJsExtensionImports,
    "no-manual-effect-runtime-in-tests": noManualEffectRuntimeInTests,
    "no-opaque-instance-fields": noOpaqueInstanceFields
  }
})
