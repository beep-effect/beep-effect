/**
 * The committed list of recent Effect changes: compare an earlier `effect`
 * package with the installed one by their type declarations, check the list
 * against the installed package, and select the part of it one change needs.
 *
 * **Details**
 *
 * Only functions that are new, and optional arguments that are new on a
 * function both releases have, are listed. A module that moved is matched by
 * its name without `unstable/` and hyphens, so a move alone adds nothing. A
 * module the earlier release has under no name is left to the module index.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import * as A from "effect/Array";
import * as Effect from "effect/Effect";
import { dual, flow, pipe } from "effect/Function";
import * as HashMap from "effect/HashMap";
import * as HashSet from "effect/HashSet";
import * as O from "effect/Option";
import * as Order from "effect/Order";
import * as Path from "effect/Path";
import * as R from "effect/Record";
import * as SemVer from "effect/SemVer";
import * as Str from "effect/String";
import { Node, Project } from "ts-morph";
import { jsDocSummary } from "../SchemaIdioms/SchemaIdioms.extract.ts";
import { EffectIdiomsError } from "./EffectIdioms.errors.ts";
import { readEffectLeaves } from "./EffectIdioms.extract.ts";
import type { ParameterDeclaration, SourceFile, Statement, TypeNode } from "ts-morph";

/**
 * The generated list of recent Effect changes, relative to the repository root.
 *
 * **Example** (Locate the list)
 *
 * ```ts import.meta.vitest name="Locate the list"
 * import { EFFECT_CHANGES_FILE } from "@beep/repo-cli/commands/EffectIdioms"
 *
 * EFFECT_CHANGES_FILE // => ".claude/skills/effect-first-development/references/recent-changes.md"
 * ```
 *
 * @category configuration
 * @since 0.0.0
 */
export const EFFECT_CHANGES_FILE = ".claude/skills/effect-first-development/references/recent-changes.md";

type Signature = ReadonlyArray<ParameterDeclaration>;

type DeclaredFunction = {
  readonly name: string;
  readonly statement: Statement;
  readonly signatures: ReadonlyArray<Signature>;
};

type ModuleTypes = {
  readonly exported: HashSet.HashSet<string>;
  readonly functions: ReadonlyArray<DeclaredFunction>;
};

const INSTALLED_VERSION = /with the installed effect `([^`]+)`/;

const MODULE_HEADING = /^## (\S+)$/;

const LISTED_NAME = /^- `([\w$]+)\(/;

const REPO_ALIASES: Readonly<Record<string, string>> = {
  A: "Array",
  Bool: "Boolean",
  Eq: "Equal",
  Num: "Number",
  O: "Option",
  P: "Predicate",
  R: "Record",
  S: "Schema",
  Str: "String",
};

const moduleKey: (specifier: string) => string = flow(
  Str.replace("effect/unstable/", "effect/"),
  Str.replaceAll("-", ""),
  Str.toLowerCase
);

const signaturesOfType = (type: TypeNode | undefined): ReadonlyArray<Signature> => {
  if (Node.isFunctionTypeNode(type)) {
    return [type.getParameters()];
  }
  return Node.isTypeLiteral(type) ? A.map(type.getCallSignatures(), (signature) => signature.getParameters()) : [];
};

const declaredFunctions = (statement: Statement): ReadonlyArray<DeclaredFunction> => {
  if (Node.isVariableStatement(statement)) {
    return A.map(statement.getDeclarations(), (declaration) => ({
      name: declaration.getName(),
      statement,
      signatures: signaturesOfType(declaration.getTypeNode()),
    }));
  }
  return Node.isFunctionDeclaration(statement)
    ? A.map(A.fromNullishOr(statement.getName()), (name) => ({
        name,
        statement,
        signatures: [statement.getParameters()],
      }))
    : [];
};

const readModuleTypes = (file: SourceFile): ModuleTypes => {
  const declared = A.flatMap(file.getStatements(), declaredFunctions);
  const direct = A.filter(
    declared,
    ({ statement }) =>
      (Node.isVariableStatement(statement) || Node.isFunctionDeclaration(statement)) && statement.isExported()
  );
  const listed = A.flatMap(file.getExportDeclarations(), (declaration) =>
    A.map(declaration.getNamedExports(), (specifier) => ({
      name: specifier.getAliasNode()?.getText() ?? specifier.getName(),
      local: declaration.hasModuleSpecifier() ? O.none<string>() : O.some(specifier.getName()),
    }))
  );
  const aliased = A.flatMap(listed, ({ name, local }) =>
    A.map(
      A.filter(declared, (candidate) => O.contains(local, candidate.name)),
      (candidate) => ({ ...candidate, name })
    )
  );
  const functions = A.map(
    R.values(
      A.groupBy(
        A.sortWith(A.appendAll(direct, aliased), (one: DeclaredFunction) => one.name, Order.String),
        (one) => one.name
      )
    ),
    (overloads) => ({ ...A.headNonEmpty(overloads), signatures: A.flatMap(overloads, (one) => one.signatures) })
  );
  return {
    exported: HashSet.fromIterable(
      A.appendAll(
        A.map(direct, (one) => one.name),
        A.map(listed, (one) => one.name)
      )
    ),
    functions: A.filter(functions, (one) => A.isReadonlyArrayNonEmpty(one.signatures)),
  };
};

const membersOfType = (type: TypeNode | undefined): ReadonlyArray<readonly [name: string, optional: boolean]> => {
  if (Node.isTypeLiteral(type)) {
    return A.map(type.getProperties(), (property) => [property.getName(), property.hasQuestionToken()]);
  }
  return Node.isUnionTypeNode(type) || Node.isIntersectionTypeNode(type)
    ? A.flatMap(type.getTypeNodes(), membersOfType)
    : [];
};

const parameterName = (parameter: ParameterDeclaration): string =>
  Node.isIdentifier(parameter.getNameNode()) ? parameter.getName() : "options";

const argumentsOf = (one: DeclaredFunction): ReadonlyArray<readonly [name: string, optional: boolean]> =>
  A.flatMap(A.flatten(one.signatures), (parameter) => {
    const name = parameterName(parameter);
    return [
      [name, parameter.isOptional() && !parameter.isRestParameter()] as const,
      ...A.map(
        membersOfType(parameter.getTypeNode()),
        ([member, optional]) => [`${name}.${member}`, optional] as const
      ),
    ];
  });

const newOptionalArguments = (earlier: DeclaredFunction, installed: DeclaredFunction): ReadonlyArray<string> => {
  const known = HashSet.fromIterable(A.map(argumentsOf(earlier), ([name]) => name));
  const added = A.dedupe(
    A.map(
      A.filter(argumentsOf(installed), ([name, optional]) => optional && !HashSet.has(known, name)),
      ([name]) => name
    )
  );
  return A.filter(added, (name) => !A.some(added, Str.startsWith(`${name}.`)));
};

const parameterText = (parameter: ParameterDeclaration): string => {
  const name = parameterName(parameter);
  if (parameter.isRestParameter()) {
    return `...${name}`;
  }
  return parameter.isOptional() ? `${name}?` : name;
};

const signatureText = (one: DeclaredFunction): string => {
  const longest = A.reduce(one.signatures, A.empty<ParameterDeclaration>(), (best, next) =>
    A.length(next) > A.length(best) ? A.fromIterable(next) : best
  );
  return `\`${one.name}(${A.join(A.map(longest, parameterText), ", ")})\``;
};

const docsOf = (statement: Statement) => (Node.isJSDocable(statement) ? statement.getJsDocs() : []);

const isDeprecated = (one: DeclaredFunction): boolean =>
  A.some(docsOf(one.statement), (doc) => A.some(doc.getTags(), (tag) => tag.getTagName() === "deprecated"));

const changeLine = (one: DeclaredFunction, added: ReadonlyArray<string>): string => {
  const summary = A.last(docsOf(one.statement)).pipe(O.flatMap((doc) => jsDocSummary(doc.getDescription())));
  const options = A.isReadonlyArrayNonEmpty(added)
    ? [
        `new optional ${A.join(
          A.map(added, (name) => `\`${name}\``),
          ", "
        )}`,
      ]
    : [];
  return `- ${A.join([signatureText(one), ...options, ...O.toArray(summary)], ": ")}`;
};

const changesOfModule = (earlier: ModuleTypes, installed: ModuleTypes): ReadonlyArray<string> => {
  const recased = HashSet.map(HashSet.difference(earlier.exported, installed.exported), Str.toLowerCase);
  return A.getSomes(
    A.map(
      A.filter(installed.functions, (one) => !isDeprecated(one) && !HashSet.has(recased, Str.toLowerCase(one.name))),
      (one) => {
        if (!HashSet.has(earlier.exported, one.name)) {
          return O.some(changeLine(one, []));
        }
        return pipe(
          A.findFirst(earlier.functions, (candidate) => candidate.name === one.name),
          O.map((before) => newOptionalArguments(before, one)),
          O.filter(A.isReadonlyArrayNonEmpty),
          O.map((added) => changeLine(one, added))
        );
      }
    )
  );
};

const typeReader = Effect.fnUntraced(function* (effectRoot: string) {
  const path = yield* Path.Path;
  const project = new Project({
    skipAddingFilesFromTsConfig: true,
    skipFileDependencyResolution: true,
    compilerOptions: { noResolve: true, noLib: true, types: [] },
  });
  return (specifier: string) => {
    const file = path.join(effectRoot, "dist", `${Str.replace("effect/", "")(specifier)}.d.ts`);
    return Effect.try({
      try: () => readModuleTypes(project.addSourceFileAtPath(file)),
      catch: (cause) => EffectIdiomsError.fromCause(cause, `could not read the types of ${specifier}`),
    });
  };
});

const installedEffectRoot = Effect.fnUntraced(function* (repoRoot: string) {
  const path = yield* Path.Path;
  return path.join(repoRoot, "node_modules", "effect");
});

/**
 * Compare an unpacked earlier `effect` package with the installed one and
 * render the list of recent changes.
 *
 * **Example** (Build the program that renders the list)
 *
 * ```ts import.meta.vitest name="Build the program that renders the list"
 * import { renderEffectChanges } from "@beep/repo-cli/commands/EffectIdioms"
 * import * as Effect from "effect/Effect"
 *
 * Effect.isEffect(renderEffectChanges(process.cwd(), "/tmp/earlier/package")) // => true
 * ```
 *
 * @param repoRoot - Absolute repository root whose installed `effect` is compared.
 * @param earlierRoot - Directory of the unpacked earlier package.
 * @returns The Markdown list, one heading per module and one line per change.
 * @category use-cases
 * @since 0.0.0
 */
export const renderEffectChanges = Effect.fn("EffectChanges.render")(function* (repoRoot: string, earlierRoot: string) {
  const installedRoot = yield* installedEffectRoot(repoRoot);
  const earlier = yield* readEffectLeaves(earlierRoot);
  const installed = yield* readEffectLeaves(installedRoot);
  const readEarlier = yield* typeReader(earlierRoot);
  const readInstalled = yield* typeReader(installedRoot);
  const earlierByKey = HashMap.fromIterable(
    A.map(earlier.modules, ({ specifier }) => [moduleKey(specifier), specifier] as const)
  );
  const shared = A.getSomes(
    A.map(
      A.sort(
        A.map(installed.modules, (module) => module.specifier),
        Order.String
      ),
      (specifier) => O.map(HashMap.get(earlierByKey, moduleKey(specifier)), (before) => [specifier, before] as const)
    )
  );
  const sections = yield* Effect.forEach(
    shared,
    Effect.fnUntraced(function* ([specifier, before]) {
      const earlierTypes = yield* readEarlier(before);
      const installedTypes = yield* readInstalled(specifier);
      const lines = changesOfModule(earlierTypes, installedTypes);
      return A.isReadonlyArrayNonEmpty(lines) ? [`## ${specifier}`, "", ...lines, ""] : [];
    }),
    { concurrency: 1 }
  );
  const from = SemVer.format(earlier.version);
  return A.join(
    [
      "# Recent changes in Effect",
      "",
      `Compares effect \`${from}\` with the installed effect \`${SemVer.format(installed.version)}\` by their types: the functions that are new, and the optional arguments that are new, in every module both releases have. A module that is new as a whole is in the module index instead.`,
      "",
      `Generated by \`bun run beep effect-idioms changes --write --from <unpacked effect ${from}>\`. Do not edit by hand.`,
      "",
      ...A.flatten(sections),
    ],
    "\n"
  );
});

type ListedModule = { readonly specifier: string; readonly lines: ReadonlyArray<string> };

const listedModules = (list: string): ReadonlyArray<ListedModule> =>
  A.reduce(Str.split(list, "\n"), A.empty<ListedModule>(), (modules, line) =>
    O.match(O.flatMap(Str.match(MODULE_HEADING)(line), A.get(1)), {
      onSome: (specifier) => A.append(modules, { specifier, lines: [] }),
      onNone: () =>
        A.isReadonlyArrayNonEmpty(modules) && Str.startsWith("- ")(line)
          ? A.modifyLastNonEmpty(modules, (module) => ({ ...module, lines: A.append(module.lines, line) }))
          : modules,
    })
  );

/**
 * Every way a list of recent changes disagrees with the installed `effect`:
 * the release it names, a module that is not installed and a name the module
 * does not export. Reads nothing outside the repository.
 *
 * **Example** (Build the program that checks a list)
 *
 * ```ts import.meta.vitest name="Build the program that checks a list"
 * import { effectChangesProblems } from "@beep/repo-cli/commands/EffectIdioms"
 * import * as Effect from "effect/Effect"
 *
 * Effect.isEffect(effectChangesProblems(process.cwd(), "# Recent changes in Effect\n")) // => true
 * ```
 *
 * @param repoRoot - Absolute repository root whose installed `effect` is read.
 * @param list - The text of the list.
 * @returns One line per problem; empty when the list is current.
 * @category validation
 * @since 0.0.0
 */
export const effectChangesProblems = Effect.fn("EffectChanges.problems")(function* (repoRoot: string, list: string) {
  const installedRoot = yield* installedEffectRoot(repoRoot);
  const { version, modules } = yield* readEffectLeaves(installedRoot);
  const readInstalled = yield* typeReader(installedRoot);
  const named = O.getOrElse(O.flatMap(Str.match(INSTALLED_VERSION)(list), A.get(1)), () => "no release");
  const release = SemVer.format(version);
  const missing = yield* Effect.forEach(
    listedModules(list),
    Effect.fnUntraced(function* ({ specifier, lines }) {
      if (!A.some(modules, (module) => module.specifier === specifier)) {
        return [`${specifier} is not installed`];
      }
      const { exported } = yield* readInstalled(specifier);
      const names = A.getSomes(A.map(lines, (line) => O.flatMap(Str.match(LISTED_NAME)(line), A.get(1))));
      return A.map(
        A.filter(names, (name) => !HashSet.has(exported, name)),
        (name) => `${specifier} does not export ${name}`
      );
    }),
    { concurrency: 1 }
  );
  return A.appendAll(
    named === release ? [] : [`the list names ${named}, but effect ${release} is installed`],
    A.flatten(missing)
  );
});

/**
 * The part of the list that covers the Effect modules a change uses.
 *
 * **Example** (Select one module)
 *
 * ```ts import.meta.vitest name="Select one module"
 * import { recentChangesFor } from "@beep/repo-cli/commands/EffectIdioms"
 *
 * const list = "## effect/Array\n\n- `one(self)`: One.\n\n## effect/Cron\n\n- `two(self)`: Two.\n"
 * recentChangesFor(list, 'import * as A from "effect/Array"') // => "## effect/Array\n\n- `one(self)`: One."
 * ```
 *
 * @param list - The text of the list.
 * @param code - Code whose `effect/*` specifiers and `Module.` names, with the repo's aliases, are looked up.
 * @returns The matching sections, or an empty string.
 * @category use-cases
 * @since 0.0.0
 */
export const recentChangesFor: {
  (code: string): (list: string) => string;
  (list: string, code: string): string;
} = dual(2, (list: string, code: string): string => {
  const specifiers = HashSet.fromIterable(
    A.map(A.fromIterable(Str.matchAll(/["'](effect\/[\w/-]+)["']/g)(code)), ([, name]) => name)
  );
  const namespaces = HashSet.fromIterable(
    A.map(A.fromIterable(Str.matchAll(/\b([A-Z]\w*)\./g)(code)), ([, name = ""]) => REPO_ALIASES[name] ?? name)
  );
  return A.join(
    A.map(
      A.filter(
        listedModules(list),
        ({ specifier }) =>
          HashSet.has(specifiers, specifier) ||
          O.exists(A.last(Str.split(specifier, "/")), (name) => HashSet.has(namespaces, name))
      ),
      ({ specifier, lines }) => A.join([`## ${specifier}`, "", ...lines], "\n")
    ),
    "\n\n"
  );
});
