/**
 * JSDoc subject analysis for Docgen package checks.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { GlobPattern, GlobPatternOptions } from "@beep/glob/GlobPattern";
import { normalizeJSDocCategory } from "@beep/repo-utils/schemas/JSDocCategories";
import { A, Str } from "@beep/utils";
import * as O from "@beep/utils/Option";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import { flow, pipe } from "effect/Function";
import * as HashMap from "effect/HashMap";
import * as Path from "effect/Path";
import * as P from "effect/Predicate";
import * as Result from "effect/Result";
import { ModuleDeclarationKind, Node, Project, SyntaxKind } from "ts-morph";
import {
  byIssueAscending,
  DocgenAnalysisSummary,
  DocgenConfigDocument,
  DocgenExportAnalysis,
  DocgenPackageAnalysis,
} from "../Docgen.schemas.ts";
import { getDeclaredJsDocs } from "./JsDocNodes.ts";
import { loadDocgenConfigDocument } from "./Workspace.ts";
import type { DomainError } from "@beep/repo-utils";
import type * as FileSystem from "effect/FileSystem";
import type {
  BindingElement,
  ExportAssignment,
  ExportDeclaration,
  ExportSpecifier,
  JSDoc,
  SourceFile,
  Statement,
  VariableDeclaration,
} from "ts-morph";
import type { DocgenExportKind, DocgenIssuePriority, DocgenWorkspacePackage } from "../Docgen.schemas.ts";

const DOCGEN_REQUIRED_TAGS = ["@category", "@example", "@since"] as const;

const normalizeSlashes = Str.replace(/\\/g, "/");

const relativePathWithinPackage = (absolutePackagePath: string, absoluteFilePath: string, path: Path.Path): string =>
  normalizeSlashes(path.relative(absolutePackagePath, absoluteFilePath));

const getJsDocs = (node: Node): ReadonlyArray<JSDoc> => {
  if (Node.isJSDocable(node) || Node.isVariableDeclaration(node)) {
    return getDeclaredJsDocs(node);
  }

  const parent = node.getParent();
  return parent !== undefined && Node.isExportAssignment(parent) ? parent.getJsDocs() : A.empty();
};

const getOwningJsDocs = (node: Node): ReadonlyArray<JSDoc> => pipe(getJsDocs(node), A.last, O.toArray);

const extractJsDocTags = flow(
  getOwningJsDocs,
  A.flatMap((doc) => A.map(doc.getTags(), (tag) => `@${tag.getTagName()}`))
);

const extractJsDocCategoryValues = flow(
  getOwningJsDocs,
  A.flatMap((doc) =>
    A.flatMap(doc.getTags(), (tag) =>
      tag.getTagName() === "category" ? [Str.trim(tag.getCommentText() ?? "")] : A.empty<string>()
    )
  )
);

const extractJsDocTagsFromText = flow(
  Str.matchAll(/@([A-Za-z][\w-]*)/g),
  A.fromIterable,
  A.flatMap((match) => (match[1] === undefined ? A.empty<string>() : [`@${match[1]}`]))
);

const extractJsDocCategoryValuesFromText = flow(
  Str.split(/\r?\n/),
  A.flatMap((line) => {
    const match = /@category(?:\s+([^*]+?))?\s*(?:\*\/)?\s*$/.exec(line);

    return match === null ? A.empty<string>() : [Str.trim(match[1] ?? "")];
  })
);

const extractContext = flow(
  getOwningJsDocs,
  A.head,
  O.flatMap((doc) => O.fromNullishOr(doc.getDescription())),
  O.map((description) => Str.trim(description)),
  O.filter((description) => description.length > 0),
  O.map((description) => {
    const [firstLine] = Str.split("\n")(description);
    return firstLine === undefined ? description : firstLine;
  }),
  O.getOrUndefined
);

const hasJsDocComment = (node: Node): boolean => getOwningJsDocs(node).length > 0;

type DocgenRequiredTag = (typeof DOCGEN_REQUIRED_TAGS)[number];

const resolveRequiredTags = (config: DocgenConfigDocument): ReadonlyArray<DocgenRequiredTag> => {
  const tags = A.empty<DocgenRequiredTag>();

  A.appendInPlace(tags, "@category");

  if (config.enforceExamples === true) {
    A.appendInPlace(tags, "@example");
  }

  if (config.enforceVersion !== false) {
    A.appendInPlace(tags, "@since");
  }

  return tags;
};

const missingRequiredTags = (
  presentTags: ReadonlyArray<string>,
  requiredTags: ReadonlyArray<DocgenRequiredTag>
): ReadonlyArray<DocgenRequiredTag> => A.filter(requiredTags, (tag) => !A.contains(presentTags, tag));

const categoryIssueMessages: (categoryValues: ReadonlyArray<string>) => ReadonlyArray<string> = flow(
  A.map(normalizeJSDocCategory),
  A.filter((category) => category.status === "rejected" || category.status === "unknown"),
  A.map((category) => category.message ?? `Invalid @category value ${category.original}.`)
);

const extractLeadingCommentTags = (node: Node): ReadonlyArray<string> =>
  pipe(
    node.getLeadingCommentRanges(),
    A.flatMap((range) => extractJsDocTagsFromText(range.getText()))
  );

const extractLeadingCommentCategoryValues = (node: Node): ReadonlyArray<string> =>
  pipe(
    node.getLeadingCommentRanges(),
    A.flatMap((range) => extractJsDocCategoryValuesFromText(range.getText()))
  );

const collectExportSpecifierTags = (sourceFile: SourceFile): HashMap.HashMap<string, ReadonlyArray<string>> => {
  let index = HashMap.empty<string, ReadonlyArray<string>>();

  for (const declaration of sourceFile.getDescendantsOfKind(SyntaxKind.ExportDeclaration)) {
    for (const specifier of declaration.getNamedExports()) {
      const exportName = specifier.getAliasNode()?.getText() ?? specifier.getName();
      const tags = pipe(
        [...extractLeadingCommentTags(specifier), ...extractJsDocTagsFromText(specifier.getText())],
        A.dedupe
      );

      if (A.isReadonlyArrayNonEmpty(tags)) {
        index = HashMap.set(index, exportName, tags);
      }
    }
  }

  return index;
};

const collectExportSpecifierCategoryValues = (
  sourceFile: SourceFile
): HashMap.HashMap<string, ReadonlyArray<string>> => {
  let index = HashMap.empty<string, ReadonlyArray<string>>();

  for (const declaration of sourceFile.getDescendantsOfKind(SyntaxKind.ExportDeclaration)) {
    for (const specifier of declaration.getNamedExports()) {
      const exportName = specifier.getAliasNode()?.getText() ?? specifier.getName();
      const categoryValues = pipe(
        [...extractLeadingCommentCategoryValues(specifier), ...extractJsDocCategoryValuesFromText(specifier.getText())],
        A.dedupe
      );

      if (A.isReadonlyArrayNonEmpty(categoryValues)) {
        index = HashMap.set(index, exportName, categoryValues);
      }
    }
  }

  return index;
};

const getExportKind = (node: Node): DocgenExportKind => {
  if (Node.isFunctionDeclaration(node)) return "function";
  if (Node.isVariableDeclaration(node)) return "const";
  if (Node.isTypeAliasDeclaration(node)) return "type";
  if (Node.isInterfaceDeclaration(node)) return "interface";
  if (Node.isClassDeclaration(node)) return "class";
  if (Node.isModuleDeclaration(node)) return "namespace";
  if (Node.isEnumDeclaration(node)) return "enum";
  return "const";
};

const computePriority = (
  hasJsDoc: boolean,
  missingTags: ReadonlyArray<string>,
  categoryIssues: ReadonlyArray<string>
): DocgenIssuePriority => {
  const issueCount = missingTags.length + categoryIssues.length;

  if (!hasJsDoc || issueCount >= 3) {
    return "high";
  }
  if (issueCount > 0) {
    return "medium";
  }
  return "low";
};

const hasAnalysisIssue = (analysis: DocgenExportAnalysis): boolean =>
  analysis.missingTags.length > 0 || analysis.categoryIssues.length > 0;

const makeExportAnalysis = (options: {
  readonly name: string;
  readonly kind: DocgenExportKind;
  readonly filePath: string;
  readonly line: number;
  readonly presentTags: ReadonlyArray<string>;
  readonly missingTags: ReadonlyArray<string>;
  readonly categoryValues: ReadonlyArray<string>;
  readonly categoryIssues: ReadonlyArray<string>;
  readonly hasJsDoc: boolean;
  readonly declarationSource: string;
  readonly context?: string | undefined;
}): DocgenExportAnalysis =>
  DocgenExportAnalysis.make({
    name: options.name,
    kind: options.kind,
    filePath: options.filePath,
    line: options.line,
    presentTags: [...options.presentTags],
    missingTags: [...options.missingTags],
    categoryValues: [...options.categoryValues],
    categoryIssues: [...options.categoryIssues],
    hasJsDoc: options.hasJsDoc,
    priority: computePriority(options.hasJsDoc, options.missingTags, options.categoryIssues),
    declarationSource: options.declarationSource,
    ...O.getSomesStruct({ context: O.fromUndefinedOr(options.context) }),
  });

const analyzeExport = (
  name: string,
  node: Node,
  filePath: string,
  requiredTags: ReadonlyArray<DocgenRequiredTag>,
  inheritedTags: ReadonlyArray<string>,
  inheritedCategoryValues: ReadonlyArray<string>
): DocgenExportAnalysis => {
  const presentTags = pipe([...extractJsDocTags(node), ...inheritedTags], A.dedupe);
  const categoryValues = pipe([...extractJsDocCategoryValues(node), ...inheritedCategoryValues], A.dedupe);
  const missingTags = missingRequiredTags(presentTags, requiredTags);
  const categoryIssues = categoryIssueMessages(categoryValues);

  return makeExportAnalysis({
    name,
    kind: getExportKind(node),
    filePath,
    line: node.getStartLineNumber(),
    presentTags,
    missingTags,
    categoryValues,
    categoryIssues,
    hasJsDoc: hasJsDocComment(node) || A.isReadonlyArrayNonEmpty(inheritedTags),
    declarationSource: node.getText(),
    context: extractContext(node),
  });
};

const analyzeModuleFileoverview = (
  sourceFile: SourceFile,
  relativeFilePath: string,
  requiredTags: ReadonlyArray<DocgenRequiredTag>
): O.Option<DocgenExportAnalysis> => {
  const match = /^(?:#![^\n]*\n)?\s*(\/\*\*[\s\S]*?\*\/)/.exec(sourceFile.getFullText());

  if (match === null) {
    if (!A.contains(requiredTags, "@since")) {
      return O.none();
    }

    return O.some(
      makeExportAnalysis({
        name: "<module fileoverview>",
        kind: "module-fileoverview",
        filePath: relativeFilePath,
        line: 1,
        presentTags: A.empty(),
        missingTags: ["@since"],
        categoryValues: A.empty(),
        categoryIssues: A.empty(),
        hasJsDoc: false,
        declarationSource: "",
        context: "Module fileoverview JSDoc is missing.",
      })
    );
  }

  const commentText = match[1] ?? "";
  const presentTags = pipe(
    ["@file", "@fileoverview", "@module", "@category", "@example"],
    A.filter((tag) => Str.includes(tag)(commentText))
  );
  const categoryValues = extractJsDocCategoryValuesFromText(commentText);
  const categoryIssues = categoryIssueMessages(categoryValues);
  const missingTags =
    /@since\b/.test(commentText) || !A.contains(requiredTags, "@since") ? A.empty<DocgenRequiredTag>() : ["@since"];

  if (missingTags.length === 0 && categoryIssues.length === 0) {
    return O.none();
  }

  const hasMissingTags = A.isReadonlyArrayNonEmpty(missingTags);
  const hasCategoryIssues = A.isReadonlyArrayNonEmpty(categoryIssues);
  const context = pipe(
    [
      pipe(
        hasMissingTags && hasCategoryIssues,
        O.liftPredicate(P.isTruthy),
        O.as("Module fileoverview is missing @since and has invalid @category metadata.")
      ),
      pipe(hasMissingTags, O.liftPredicate(P.isTruthy), O.as("Module fileoverview is missing @since.")),
    ] satisfies ReadonlyArray<O.Option<string>>,
    O.firstSomeOf,
    O.getOrElse(() => "Module fileoverview has invalid @category metadata.")
  );

  return O.some(
    makeExportAnalysis({
      name: "<module fileoverview>",
      kind: "module-fileoverview",
      filePath: relativeFilePath,
      line: 1,
      presentTags,
      missingTags,
      categoryValues,
      categoryIssues,
      hasJsDoc: true,
      declarationSource: commentText,
      context,
    })
  );
};

const excludeGlob = GlobPatternOptions.make({ dot: true, nonegate: true, nocomment: true });

const sourceFileMatchesExclude = (
  absolutePackagePath: string,
  srcDir: string,
  sourceFilePath: string,
  pattern: string
): boolean => {
  const normalizedPattern = normalizeSlashes(Str.replace(/^\.\//, "")(pattern));
  const packageRelative = Str.replace(
    `${normalizeSlashes(absolutePackagePath)}/`,
    ""
  )(normalizeSlashes(sourceFilePath));
  const srcRelative = Str.startsWith(`${srcDir}/`)(packageRelative)
    ? Str.slice(srcDir.length + 1)(packageRelative)
    : packageRelative;
  const compiled = Result.getOrThrow(GlobPattern.compileResult(normalizedPattern, excludeGlob));

  return A.some([packageRelative, srcRelative], (candidate) => compiled.matches(candidate));
};

const getSourceFilePaths = (
  project: Project,
  absolutePackagePath: string,
  srcDir: string,
  exclude: ReadonlyArray<string>
): ReadonlyArray<string> => {
  const baseDir = normalizeSlashes(`${absolutePackagePath}/${srcDir}`);

  return pipe(
    project.getFileSystem().globSync([`${baseDir}/**/*.ts`, `${baseDir}/**/*.tsx`]),
    A.map(normalizeSlashes),
    A.filter((filePath) => !Str.endsWith(".d.ts")(filePath)),
    A.filter(
      (filePath) =>
        !A.some(exclude, (pattern) => sourceFileMatchesExclude(absolutePackagePath, srcDir, filePath, pattern))
    )
  );
};

type NamedDeclaration = readonly [name: string, declaration: Node];

const bindingDeclarations = (declaration: VariableDeclaration | BindingElement): ReadonlyArray<NamedDeclaration> => {
  const nameNode = declaration.getNameNode();

  if (Node.isIdentifier(nameNode)) {
    return [[nameNode.getText(), declaration]];
  }

  return pipe(
    nameNode.getElements(),
    A.filter((element): element is BindingElement => Node.isBindingElement(element)),
    A.flatMap(bindingDeclarations)
  );
};

const moduleDeclarationName = (statement: Statement): O.Option<string> => {
  if (!Node.isModuleDeclaration(statement) || statement.getDeclarationKind() === ModuleDeclarationKind.Global) {
    return O.none();
  }

  const nameNodes = statement.getNameNodes();

  return Node.isNode(nameNodes)
    ? O.none()
    : pipe(
        A.head(nameNodes),
        O.map((nameNode) => nameNode.getText())
      );
};

const statementLocalDeclarations = (statement: Statement): ReadonlyArray<NamedDeclaration> => {
  if (Node.isVariableStatement(statement)) {
    return A.flatMap(statement.getDeclarations(), bindingDeclarations);
  }

  if (Node.isModuleDeclaration(statement)) {
    return pipe(
      moduleDeclarationName(statement),
      O.map((name): NamedDeclaration => [name, statement]),
      O.toArray
    );
  }

  if (
    Node.isFunctionDeclaration(statement) ||
    Node.isClassDeclaration(statement) ||
    Node.isInterfaceDeclaration(statement) ||
    Node.isTypeAliasDeclaration(statement) ||
    Node.isEnumDeclaration(statement)
  ) {
    return pipe(
      O.fromUndefinedOr(statement.getName()),
      O.map((name): NamedDeclaration => [name, statement]),
      O.toArray
    );
  }

  return A.empty();
};

const groupDeclarationsByName = A.reduce(
  HashMap.empty<string, ReadonlyArray<Node>>(),
  (groups: HashMap.HashMap<string, ReadonlyArray<Node>>, [name, declaration]: NamedDeclaration) =>
    HashMap.set(groups, name, A.append(O.getOrElse(HashMap.get(groups, name), A.empty<Node>), declaration))
);

const localDeclarationsNamed = (
  localDeclarations: HashMap.HashMap<string, ReadonlyArray<Node>>,
  name: string
): ReadonlyArray<Node> => O.getOrElse(HashMap.get(localDeclarations, name), A.empty<Node>);

const exportAssignmentDeclarations = (
  statement: ExportAssignment,
  localDeclarations: HashMap.HashMap<string, ReadonlyArray<Node>>
): ReadonlyArray<NamedDeclaration> => {
  if (statement.isExportEquals()) {
    return A.empty();
  }

  const expression = statement.getExpression();

  return Node.isIdentifier(expression)
    ? A.map(
        localDeclarationsNamed(localDeclarations, expression.getText()),
        (declaration): NamedDeclaration => ["default", declaration]
      )
    : [["default", expression]];
};

const exportSpecifierDeclarations =
  (localDeclarations: HashMap.HashMap<string, ReadonlyArray<Node>>) =>
  (specifier: ExportSpecifier): ReadonlyArray<NamedDeclaration> => {
    const exportedName = specifier.getAliasNode()?.getText() ?? specifier.getName();

    return A.map(
      localDeclarationsNamed(localDeclarations, specifier.getName()),
      (declaration): NamedDeclaration => [exportedName, declaration]
    );
  };

const exportListDeclarations = (
  statement: ExportDeclaration,
  localDeclarations: HashMap.HashMap<string, ReadonlyArray<Node>>
): ReadonlyArray<NamedDeclaration> =>
  statement.hasModuleSpecifier()
    ? A.empty()
    : A.flatMap(statement.getNamedExports(), exportSpecifierDeclarations(localDeclarations));

const keywordExportDeclarations = (statement: Statement): ReadonlyArray<NamedDeclaration> => {
  if (!Node.isExportable(statement) || !statement.hasExportKeyword()) {
    return A.empty();
  }

  return statement.hasDefaultKeyword() ? [["default", statement]] : statementLocalDeclarations(statement);
};

const statementExportedDeclarations = (
  statement: Statement,
  localDeclarations: HashMap.HashMap<string, ReadonlyArray<Node>>
): ReadonlyArray<NamedDeclaration> => {
  if (Node.isExportAssignment(statement)) {
    return exportAssignmentDeclarations(statement, localDeclarations);
  }

  if (Node.isExportDeclaration(statement)) {
    return exportListDeclarations(statement, localDeclarations);
  }

  return keywordExportDeclarations(statement);
};

const collectExportedDeclarations = (sourceFile: SourceFile): HashMap.HashMap<string, ReadonlyArray<Node>> => {
  const statements = sourceFile.getStatements();
  const localDeclarations = pipe(statements, A.flatMap(statementLocalDeclarations), groupDeclarationsByName);

  return pipe(
    statements,
    A.flatMap((statement) => statementExportedDeclarations(statement, localDeclarations)),
    groupDeclarationsByName
  );
};

const analyzeSourceFile = (
  sourceFile: SourceFile,
  absolutePackagePath: string,
  path: Path.Path,
  requiredTags: ReadonlyArray<DocgenRequiredTag>
): ReadonlyArray<DocgenExportAnalysis> => {
  const relativeFilePath = relativePathWithinPackage(absolutePackagePath, sourceFile.getFilePath(), path);
  const exportSpecifierTags = collectExportSpecifierTags(sourceFile);
  const exportSpecifierCategoryValues = collectExportSpecifierCategoryValues(sourceFile);
  const directExports = pipe(
    A.fromIterable(collectExportedDeclarations(sourceFile)),
    A.flatMap(([name, localDeclarations]) => {
      const declarationGroupTags = pipe(localDeclarations, A.flatMap(extractJsDocTags), A.dedupe);
      const declarationGroupCategoryValues = pipe(localDeclarations, A.flatMap(extractJsDocCategoryValues), A.dedupe);
      const specifierTags = O.getOrElse(HashMap.get(exportSpecifierTags, name), A.empty<string>);
      const specifierCategoryValues = O.getOrElse(HashMap.get(exportSpecifierCategoryValues, name), A.empty<string>);

      return A.map(localDeclarations, (declaration) =>
        analyzeExport(
          name,
          declaration,
          relativeFilePath,
          requiredTags,
          [...declarationGroupTags, ...specifierTags],
          [...declarationGroupCategoryValues, ...specifierCategoryValues]
        )
      );
    })
  );

  if (directExports.length === 0 && sourceFile.getExportDeclarations().length === 0) {
    return A.empty();
  }

  const moduleFileoverview = analyzeModuleFileoverview(sourceFile, relativeFilePath, requiredTags);

  return pipe(O.toArray(moduleFileoverview), A.appendAll(directExports));
};

const computeAnalysisSummary = (analyses: ReadonlyArray<DocgenExportAnalysis>): DocgenAnalysisSummary =>
  DocgenAnalysisSummary.make({
    totalExports: analyses.length,
    fullyDocumented: A.filter(analyses, (analysis) => !hasAnalysisIssue(analysis)).length,
    missingDocumentation: A.filter(analyses, hasAnalysisIssue).length,
    missingCategory: A.filter(analyses, (analysis) => A.contains(analysis.missingTags, "@category")).length,
    invalidCategory: A.filter(analyses, (analysis) => A.isReadonlyArrayNonEmpty(analysis.categoryIssues)).length,
    missingExample: A.filter(analyses, (analysis) => A.contains(analysis.missingTags, "@example")).length,
    missingSince: A.filter(analyses, (analysis) => A.contains(analysis.missingTags, "@since")).length,
  });

/**
 * Analyze required JSDoc metadata for one workspace package.
 *
 * **Gotchas**
 *
 * - `docgen.json` exclude patterns are developer configuration: one that fails to compile is a
 *   defect, not a typed failure.
 * - They compile as minimatch globs with dot matching and no negation or comments, so `*`
 *   matches a dot-leading segment and a leading `!` or `#` is literal. `?`, `[..]`, `{a,b}`,
 *   `+(..)`, `\` and an in-segment `**` (`src/**.ts`) are glob magic.
 *
 * **Example** (Analyze package JSDoc metadata)
 *
 * ```ts
 * import { analyzePackageDocumentation } from "@beep/repo-cli/commands/Docgen/internal/JsDocAnalysis"
 * import { DocgenWorkspacePackage } from "@beep/repo-cli/commands/Docgen/Docgen.schemas"
 * import * as Effect from "effect/Effect";
 * const target = DocgenWorkspacePackage.make({
 *   name: "@beep/repo-cli",
 *   relativePath: "packages/tooling/tool/cli",
 *   absolutePath: "/repo/packages/tooling/tool/cli",
 *   docsOutputPath: "tooling/tool/cli",
 *   hasDocgenConfig: true,
 *   hasGeneratedDocs: true,
 *   status: "configured-and-generated"
 * })
 * const program = analyzePackageDocumentation(target)
 * console.log(Effect.isEffect(program))
 * ```
 *
 * @param targetPackage - Workspace package to inspect.
 * @returns Package analysis with sorted export findings and summary counts.
 * @effects Reads package-local docgen config and TypeScript source files.
 * @category workflows
 * @since 0.0.0
 */
export const analyzePackageDocumentation: (
  targetPackage: DocgenWorkspacePackage
) => Effect.Effect<DocgenPackageAnalysis, DomainError, FileSystem.FileSystem | Path.Path> = Effect.fn(
  "DocgenOperations.analyzePackageDocumentation"
)(function* (targetPackage) {
  const path = yield* Path.Path;
  const config = targetPackage.hasDocgenConfig
    ? yield* loadDocgenConfigDocument(targetPackage.absolutePath)
    : DocgenConfigDocument.make({
        srcDir: "src",
        exclude: A.empty(),
      });
  const project = new Project({ skipAddingFilesFromTsConfig: true });
  const srcDir = config.srcDir;
  const exclude = config.exclude;
  const requiredTags = resolveRequiredTags(config);
  const analyses = pipe(
    getSourceFilePaths(project, targetPackage.absolutePath, srcDir, exclude),
    A.flatMap((filePath) => {
      const sourceFile = project.addSourceFileAtPath(filePath);
      const fileAnalyses = analyzeSourceFile(sourceFile, targetPackage.absolutePath, path, requiredTags);
      project.removeSourceFile(sourceFile);
      return fileAnalyses;
    }),
    A.sort(byIssueAscending)
  );
  const timestamp = yield* DateTime.now.pipe(Effect.map(DateTime.formatIso));

  return DocgenPackageAnalysis.make({
    packageName: targetPackage.name,
    packagePath: targetPackage.relativePath,
    timestamp,
    exports: analyses,
    summary: computeAnalysisSummary(analyses),
  });
});
