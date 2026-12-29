/**
 * Package-local identity leaf for `@beep/github-commands`.
 *
 * **Details**
 *
 * `WorkflowCommand` mints its schema identifiers from this leaf instead of
 * `@beep/identity/packages`, so loading a command module never loads the
 * identity registry. The value equals the registry's `$GithubCommandsId`; a
 * test in this package asserts it through the identifiers the module mints.
 *
 * **Gotchas**
 *
 * The export is not annotated with `IdentityComposer<"@beep/github-commands">`.
 * The inferred type is the same, but checking the call against the annotation
 * makes the checker measure `IdentityComposer`'s variance in every program
 * that loads this module.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { $BeepId } from "@beep/identity/Root"

/**
 * Identity composer for the `@beep/github-commands` package, built without
 * the identity registry.
 *
 * **Details**
 *
 * `@beep/github-commands` exports no `internal/*` path, so the example shows
 * the expression this leaf evaluates; package modules import
 * `$GithubCommandsId` from this file by relative path.
 *
 * **Example** (Build the same composer from the root)
 *
 * ```ts
 * import { $BeepId } from "@beep/identity/Root"
 *
 * console.log($BeepId.create("github-commands").create("WorkflowCommand").make("AnnotationProperties"))
 * // "@beep/github-commands/WorkflowCommand/AnnotationProperties"
 * ```
 *
 * @category configuration
 * @since 0.0.0
 */
export const $GithubCommandsId = /*#__PURE__*/ $BeepId.create("github-commands")
