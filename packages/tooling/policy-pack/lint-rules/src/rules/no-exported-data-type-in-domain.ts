/**
 * Oxlint rule reporting exported hand-written data types in the domain packages, where a
 * model is a schema and its type is derived from that schema.
 *
 * @packageDocumentation
 * @since 0.0.0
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

const SCHEMA_VALUE_PATTERN =
  /\b(?:S|Schema)\.(?:Class|Struct|TaggedClass|TaggedStruct|Opaque|Error|TaggedError|declare|decodeTo|transform)\b|\b(?:Mapped)?LiteralKit\s*\(/u;

const isFunctionType = (node: ESTree.TSType): boolean =>
  node.type === "TSParenthesizedType"
    ? isFunctionType(node.typeAnnotation)
    : node.type === "TSFunctionType" || node.type === "TSConstructorType";

const isDataMember = (member: ESTree.TSSignature): boolean =>
  member.type === "TSPropertySignature" || member.type === "TSIndexSignature"
    ? member.typeAnnotation === null || !isFunctionType(member.typeAnnotation.typeAnnotation)
    : false;

const isReadonlyUtility = (node: ESTree.TSType): node is ESTree.TSTypeReference =>
  node.type === "TSTypeReference" && node.typeName.type === "Identifier" && node.typeName.name === "Readonly";

const spellsDataShape = (node: ESTree.TSType): boolean => {
  if (node.type === "TSTypeLiteral") return A.some(node.members, isDataMember);
  if (node.type === "TSParenthesizedType") return spellsDataShape(node.typeAnnotation);
  if (node.type === "TSIntersectionType" || node.type === "TSUnionType") return A.some(node.types, spellsDataShape);
  return isReadonlyUtility(node) && node.typeArguments !== null && A.some(node.typeArguments.params, spellsDataShape);
};

const isHandWrittenDataType = (node: TypeDeclaration): boolean =>
  node.typeParameters === null &&
  (node.type === "TSInterfaceDeclaration"
    ? A.isReadonlyArrayNonEmpty(node.extends) || A.some(node.body.body, isDataMember)
    : spellsDataShape(node.typeAnnotation));

const separatelyExportedNames = (statement: ProgramStatement): ReadonlyArray<string> => {
  if (statement.type === "ExportNamedDeclaration" && statement.source === null)
    return A.getSomes(A.map(statement.specifiers, ({ local }) => identifierName(local)));
  return statement.type === "ExportDefaultDeclaration" && statement.declaration.type === "Identifier"
    ? [statement.declaration.name]
    : [];
};

const exportedDeclaration = (statement: ProgramStatement) =>
  statement.type === "ExportNamedDeclaration" || statement.type === "ExportDefaultDeclaration"
    ? statement.declaration
    : null;

const exportedTypeDeclaration = (
  statement: ProgramStatement,
  exportedNames: HashSet.HashSet<string>
): O.Option<TypeDeclaration> => {
  const exported = exportedDeclaration(statement);
  const node = exported ?? statement;
  if (node.type !== "TSInterfaceDeclaration" && node.type !== "TSTypeAliasDeclaration") return O.none();
  return exported !== null || HashSet.has(exportedNames, node.id.name) ? O.some(node) : O.none();
};

const declaredName = (id: ESTree.BindingPattern): O.Option<string> =>
  id.type === "Identifier" ? O.some(id.name) : O.none();

const exportedSchemaNames = (
  statement: ProgramStatement,
  exportedNames: HashSet.HashSet<string>,
  getText: (node: ESTree.Expression) => string
): ReadonlyArray<string> => {
  const exported = exportedDeclaration(statement);
  const node = exported ?? statement;
  const values =
    node.type === "VariableDeclaration"
      ? A.map(node.declarations, ({ id, init }) => ({ name: declaredName(id), value: init }))
      : node.type === "ClassDeclaration"
        ? [{ name: identifierName(node.id), value: node.superClass }]
        : [];
  return A.getSomes(
    A.map(values, ({ name, value }) =>
      O.filter(
        name,
        (found) =>
          (exported !== null || HashSet.has(exportedNames, found)) &&
          value !== null &&
          SCHEMA_VALUE_PATTERN.test(getText(value))
      )
    )
  );
};

/**
 * Oxlint rule that refuses an exported `interface`, and an exported `type` that spells out an
 * object shape, in `packages/<slice>/domain/src`.
 *
 * **Details**
 *
 * An object shape counts when it stands alone, in an intersection or union, in parentheses or
 * inside `Readonly<...>`, and has at least one member that is not a function. An interface that
 * extends another type always counts. A type that shares its name with a schema exported from the
 * same file, types derived from a schema (`typeof X.Type`, `typeof X.Encoded`), branded and
 * template literal types, declarations with type parameters and the members of a
 * `declare namespace` companion are allowed.
 *
 * **Example** (Read the rule description)
 *
 * ```ts
 * import { strictEqual } from "node:assert/strict"
 * import plugin from "@beep/lint-rules/oxlint"
 *
 * const description = plugin.rules["no-exported-data-type-in-domain"]?.meta?.docs?.description
 *
 * strictEqual(description, "Disallow exported interfaces and object types in domain packages")
 * ```
 *
 * @category tools
 * @since 0.0.0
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
        const schemaNames = HashSet.fromIterable(
          A.flatMap(program.body, (statement) =>
            exportedSchemaNames(statement, exportedNames, (node) => context.sourceCode.getText(node))
          )
        );
        for (const { id } of A.filter(
          declarations,
          (node) => isHandWrittenDataType(node) && !HashSet.has(schemaNames, node.id.name)
        )) {
          context.report({
            node: id,
            message: `Exported data type "${id.name}" must be a schema: declare it with effect/Schema and derive the type with "typeof ${id.name}.Type".`,
          });
        }
      },
    };
  },
});
