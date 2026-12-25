/**
 * Oxlint rule reporting exported hand-written data types in the domain packages, where a
 * model is a schema and its type is derived from that schema.
 *
 * @packageDocumentation
 * @since 0.1.0
 */

import { defineRule } from "@oxlint/plugins";
import * as A from "effect/Array";
import * as HashSet from "effect/HashSet";
import * as O from "effect/Option";
import { identifierName, toRepoPath } from "./utils.ts";
import type { ESTree } from "@oxlint/plugins";

type TypeDeclaration = ESTree.TSInterfaceDeclaration | ESTree.TSTypeAliasDeclaration;

type ProgramStatement = ESTree.Program["body"][number];

const DOMAIN_SOURCE_PATH = /(?:^|\/)packages\/[^/]+\/domain\/src\//u;

const isReadonlyUtility = (node: ESTree.TSType): node is ESTree.TSTypeReference =>
  node.type === "TSTypeReference" && node.typeName.type === "Identifier" && node.typeName.name === "Readonly";

const spellsObjectShape = (node: ESTree.TSType): boolean => {
  if (node.type === "TSTypeLiteral") return true;
  if (node.type === "TSParenthesizedType") return spellsObjectShape(node.typeAnnotation);
  if (node.type === "TSIntersectionType" || node.type === "TSUnionType") return A.some(node.types, spellsObjectShape);
  return isReadonlyUtility(node) && node.typeArguments !== null && A.some(node.typeArguments.params, spellsObjectShape);
};

const isHandWrittenDataType = (node: TypeDeclaration): boolean =>
  node.typeParameters === null && (node.type === "TSInterfaceDeclaration" || spellsObjectShape(node.typeAnnotation));

const separatelyExportedNames = (statement: ProgramStatement): ReadonlyArray<string> => {
  if (statement.type === "ExportNamedDeclaration" && statement.source === null)
    return A.getSomes(A.map(statement.specifiers, ({ local }) => identifierName(local)));
  return statement.type === "ExportDefaultDeclaration" && statement.declaration.type === "Identifier"
    ? [statement.declaration.name]
    : [];
};

const exportedTypeDeclaration = (
  statement: ProgramStatement,
  exportedNames: HashSet.HashSet<string>
): O.Option<TypeDeclaration> => {
  const isExport = statement.type === "ExportNamedDeclaration" || statement.type === "ExportDefaultDeclaration";
  const node = isExport ? statement.declaration : statement;
  if (node === null || (node.type !== "TSInterfaceDeclaration" && node.type !== "TSTypeAliasDeclaration"))
    return O.none();
  return isExport || HashSet.has(exportedNames, node.id.name) ? O.some(node) : O.none();
};

/**
 * Oxlint rule that refuses an exported `interface`, and an exported `type` that spells out an
 * object shape, in `packages/<slice>/domain/src`.
 *
 * **Details**
 *
 * An object shape counts when it stands alone, in an intersection or union, in parentheses or
 * inside `Readonly<...>`. Types derived from a schema (`typeof X.Type`, `typeof X.Encoded`),
 * branded and template literal types, declarations with type parameters and the members of a
 * `declare namespace` companion are allowed.
 *
 * **Example** (Read the rule description)
 *
 * ```ts
 * import { strictEqual } from "node:assert/strict"
 * import plugin from "@beep/lint-rules/oxlint"
 *
 * const description = plugin.rules["no-exported-data-type-in-domain"]?.meta.docs.description
 *
 * strictEqual(description, "Disallow exported interfaces and object types in domain packages")
 * ```
 *
 * @category tools
 * @since 0.1.0
 */
export default defineRule({
  meta: {
    type: "problem",
    docs: { description: "Disallow exported interfaces and object types in domain packages" },
  },
  create(context) {
    if (!DOMAIN_SOURCE_PATH.test(toRepoPath(context.filename, context.cwd))) return {};

    return {
      Program(program) {
        const exportedNames = HashSet.fromIterable(A.flatMap(program.body, separatelyExportedNames));
        const declarations = A.getSomes(
          A.map(program.body, (statement) => exportedTypeDeclaration(statement, exportedNames))
        );
        for (const { id } of A.filter(declarations, isHandWrittenDataType)) {
          context.report({
            node: id,
            message: `Exported data type "${id.name}" must be a schema: declare it with effect/Schema and derive the type with "typeof ${id.name}.Type".`,
          });
        }
      },
    };
  },
});
