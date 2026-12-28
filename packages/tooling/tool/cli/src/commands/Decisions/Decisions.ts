/**
 * Reads the decision files of the repository, resolves what they name and what names them.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { Git } from "@beep/git/Git";
import { $RepoCliId } from "@beep/identity/packages";
import { DomainError, findRepoRoot } from "@beep/repo-utils";
import * as A from "effect/Array";
import * as Effect from "effect/Effect";
import * as Toml from "effect/encoding/Toml";
import * as FileSystem from "effect/FileSystem";
import { pipe } from "effect/Function";
import * as HashSet from "effect/HashSet";
import * as O from "effect/Option";
import * as Order from "effect/Order";
import * as Path from "effect/Path";
import * as P from "effect/Predicate";
import * as R from "effect/Record";
import * as Result from "effect/Result";
import * as S from "effect/Schema";
import * as Str from "effect/String";
import * as Struct from "effect/Struct";
import { ts } from "ts-morph";
import {
  DecisionDate,
  DecisionFileName,
  DecisionSingleLine,
  readDecisionFrontmatter,
} from "../../internal/decisions/DecisionFile.ts";
import type { DecisionFrontmatterReader } from "../../internal/decisions/DecisionFile.ts";

const $I = $RepoCliId.create("commands/Decisions/Decisions");

const READ = { concurrency: 32 } as const;
const BODY_MAX_LINES = 12;
const DECISION_FILE = /^(?:(?:packages|apps|tools)\/(?:.+\/)?)?decisions\/[^/]+\.md$/u;
const GOAL_DECISION_FILE = /^goals\/[^/]+\/decisions\/.+$/u;
const DATED_SLUG = /^\d{4}-\d{2}-\d{2}-(.+)\.md$/u;
const SOURCE_FILE = /\.(?:[cm]?[jt]s|[jt]sx)$/u;
const KEYED_FILE = /\.(?:json|toml)$/u;
const POINTER = /^\/\/\s*decision: ([a-z0-9][a-z0-9-]*)\s*$/u;
const FENCE = /^\s*(?:```|~~~)/mu;
const LINT_ENFORCER = /^lint:[\w@/.:-]+$/u;
const TEST_CALLEES = HashSet.make("describe", "it", "test", "suite");

const anchorOf = (name: string, pattern: RegExp, description: string) =>
  S.String.check(S.isPattern(pattern, { message: `Expected ${description}` })).pipe(
    $I.annoteSchema(name, { description })
  );

const DecisionFrontmatter = S.Struct({
  title: DecisionSingleLine,
  date: DecisionDate,
  reversal: DecisionSingleLine,
  governs: S.NonEmptyArray(
    anchorOf(
      "DecisionAnchor",
      /^(?!\/)(?!(?:.*\/)?\.\.(?:\/|#))[^#\s]+#\S+$/u,
      "<package-relative path>#<declaration name>"
    )
  ),
  enforcedBy: S.Array(
    anchorOf(
      "DecisionEnforcer",
      /^(?:lint:[\w@/.:-]+|(?!lint:)(?!\/)(?!(?:.*\/)?\.\.(?:\/|#))[^#\s]+#\S(?:.*\S)?)$/u,
      "lint:<rule> or <package-relative test path>#<describe or test title>"
    )
  ),
  supersedes: S.optionalKey(DecisionFileName),
  pullRequest: S.optionalKey(S.Int.check(S.isGreaterThan(0))),
}).pipe($I.annoteSchema("DecisionFrontmatter", { description: "The YAML frontmatter of a package decision file." }));

const reader: DecisionFrontmatterReader<typeof DecisionFrontmatter.Type> = {
  schemaName: "DecisionFrontmatter",
  requiredKeys: "title, date, reversal, governs, enforcedBy",
  allowedKeys: Struct.keys(DecisionFrontmatter.fields),
  decode: S.decodeUnknownEffect(DecisionFrontmatter, { onExcessProperty: "error", errors: "all" }),
};

const GoalDecisionFrontmatter = S.Struct({
  title: DecisionSingleLine,
  date: DecisionDate,
  reversal: DecisionSingleLine,
  kind: S.optionalKey(S.Literal("checkpoint")),
  lane: S.optionalKey(DecisionSingleLine),
  pullRequest: S.optionalKey(S.Int.check(S.isGreaterThan(0))),
}).pipe($I.annoteSchema("GoalDecisionFrontmatter", { description: "The YAML frontmatter of a goal's decision file." }));

const goalReader: DecisionFrontmatterReader<typeof GoalDecisionFrontmatter.Type> = {
  schemaName: "GoalDecisionFrontmatter",
  requiredKeys: "title, date, reversal",
  allowedKeys: Struct.keys(GoalDecisionFrontmatter.fields),
  decode: S.decodeUnknownEffect(GoalDecisionFrontmatter, { onExcessProperty: "error", errors: "all" }),
};

const parseSource = (file: string, text: string): ts.SourceFile =>
  ts.createSourceFile(file, text, ts.ScriptTarget.Latest, false);

const variableNames = ({ initializer, name }: ts.VariableDeclaration): ReadonlyArray<string> => {
  if (!ts.isIdentifier(name)) return [];
  const elements = initializer !== undefined && ts.isArrayLiteralExpression(initializer) ? initializer.elements : [];
  return [name.text, ...A.map(A.filter(elements, ts.isStringLiteralLike), (element) => `${name.text}.${element.text}`)];
};

const declarationNames = (statement: ts.Statement): ReadonlyArray<string> => {
  if (ts.isVariableStatement(statement)) {
    return A.flatMap(statement.declarationList.declarations, variableNames);
  }
  const named =
    ts.isFunctionDeclaration(statement) ||
    ts.isClassDeclaration(statement) ||
    ts.isInterfaceDeclaration(statement) ||
    ts.isTypeAliasDeclaration(statement) ||
    ts.isEnumDeclaration(statement);
  return named && statement.name !== undefined ? [statement.name.text] : [];
};

const calleeRoot = (expression: ts.Expression): string => {
  if (ts.isPropertyAccessExpression(expression) || ts.isCallExpression(expression)) {
    return calleeRoot(expression.expression);
  }
  return ts.isIdentifier(expression) ? expression.text : "";
};

type SourceText = { readonly file: string; readonly text: string };

const testTitles = ({ file, text }: SourceText): O.Option<ReadonlyArray<string>> => {
  const source = parseSource(file, text);
  const visit = (node: ts.Node): ReadonlyArray<string> => {
    const nested = A.flatMap(node.getChildren(source), visit);
    if (!ts.isCallExpression(node) || !HashSet.has(TEST_CALLEES, calleeRoot(node.expression))) return nested;
    const title = node.arguments[0];
    return title !== undefined && ts.isStringLiteralLike(title) ? [title.text, ...nested] : nested;
  };
  return O.some(visit(source));
};

const decodeJsonSections = S.decodeOption(S.fromJsonString(S.Record(S.String, S.Unknown)));

const jsonKeys = (text: string): O.Option<ReadonlyArray<string>> =>
  O.map(decodeJsonSections(text), (sections) =>
    A.flatMap(R.toEntries(sections), ([section, value]) =>
      P.isObject(value) ? A.map(Struct.keys(value), (key) => `${section}.${String(key)}`) : []
    )
  );

const tomlNames = (text: string): O.Option<ReadonlyArray<string>> =>
  O.map(Result.getSuccess(Toml.parse(text)), (document) =>
    pipe(
      R.values(document),
      A.flatMap((section) => (A.isArray(section) ? section : [section])),
      A.filter(P.isObject),
      A.flatMap((entry) => [R.get(entry, "name"), R.get(entry, "id")]),
      A.getSomes,
      A.filter(P.isString)
    )
  );

/**
 * The names a decision's `governs` can hold for one file.
 *
 * **Details**
 *
 * A source file gives its top-level declarations, and each string in a top-level array as `<array>.<string>`.
 * JSON gives `<section>.<key>`, TOML the `name` and the `id` of each table and of each entry in an array of tables.
 *
 * **Example** (Name an override and a held package)
 *
 * ```ts import.meta.vitest name="Name an override and a held package"
 * import { governableNames } from "@beep/repo-cli/commands/Decisions"
 *
 * import * as O from "effect/Option"
 *
 * governableNames({ file: "package.json", text: '{"overrides":{"zod":"4.6.6"}}' }) // => O.some(["overrides.zod"])
 * governableNames({ file: "a.ts", text: 'const held = ["vitest"]' }) // => O.some(["held", "held.vitest"])
 * ```
 *
 * @param source - The path, whose extension picks the reader, and the file's text.
 * @returns The names in file order, or none when the JSON or TOML cannot be parsed.
 * @category parsing
 * @since 0.0.0
 */
export const governableNames = ({ file, text }: SourceText): O.Option<ReadonlyArray<string>> => {
  if (Str.endsWith(".json")(file)) return jsonKeys(text);
  if (Str.endsWith(".toml")(file)) return tomlNames(text);
  return O.some(A.flatMap(parseSource(file, text).statements, declarationNames));
};

const pointersIn = (file: string, text: string) => {
  if (!Str.includes("decision:")(text)) return [];
  const source = parseSource(file, text);
  const outsideJsDoc = (node: ts.Node): ReadonlyArray<ts.Node> =>
    ts.isJSDoc(node) ? [] : [node, ...A.flatMap(node.getChildren(source), outsideJsDoc)];
  const nodes = outsideJsDoc(source);
  const jsxTexts = A.filter(nodes, ts.isJsxText);
  const inJsxText = (position: number) => A.some(jsxTexts, ({ end, pos }) => pos <= position && position < end);
  return pipe(
    nodes,
    A.flatMap(({ end, pos }) => [
      ...(ts.getLeadingCommentRanges(text, pos) ?? []),
      ...(ts.getTrailingCommentRanges(text, end) ?? []),
    ]),
    A.flatMap(({ end, pos }) => {
      const slug = POINTER.exec(Str.slice(pos, end)(text))?.[1];
      return slug === undefined || inJsxText(pos) ? [] : [{ pos, slug }];
    }),
    A.dedupeWith((left, right) => left.pos === right.pos),
    A.map(({ pos, slug }) => ({ line: source.getLineAndCharacterOfPosition(pos).line + 1, slug }))
  );
};

const splitAnchor = (anchor: string): readonly [file: string, name: string] => {
  const [file = "", ...name] = Str.split("#")(anchor);
  return [file, A.join(name, "#")];
};

const loadTracked = Effect.fn("Decisions.loadTracked")(function* (cwd: string) {
  const git = yield* Git;
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const root = yield* findRepoRoot(cwd).pipe(
    Effect.mapError(DomainError.newCause("Failed to locate the repository root"))
  );
  const entries = yield* git
    .lsFiles(root)
    .pipe(Effect.mapError((cause) => DomainError.newCause(`git ls-files failed: ${cause.message}`)(cause)));
  const files = A.flatMap(entries, ({ mode, path: file }) => (Str.startsWith("100")(mode) ? [file] : []));
  const packages = pipe(
    files,
    A.filter((file) => path.basename(file) === "package.json"),
    A.map((file) => path.dirname(file)),
    HashSet.fromIterable
  );
  const ownerOf = (file: string): string => {
    const directory = path.dirname(file);
    return directory === "." || HashSet.has(packages, directory) ? directory : ownerOf(directory);
  };
  const read = (file: string) =>
    fs.readFileString(path.join(root, file)).pipe(
      Effect.asSome,
      Effect.catchReason("PlatformError", "NotFound", () => Effect.succeedNone),
      Effect.mapError(DomainError.newCause(`Failed to read ${file}`))
    );
  return { files, tracked: HashSet.fromIterable(files), packages, ownerOf, path, read, root };
});

type Tracked = Effect.Success<ReturnType<typeof loadTracked>>;

const bodyProblem = (body: string): O.Option<string> => {
  if (A.length(Str.split("\n")(body)) > BODY_MAX_LINES) {
    return O.some(`the body must be at most ${BODY_MAX_LINES} lines.`);
  }
  return FENCE.test(body) ? O.some("the body must be prose without code fences.") : O.none();
};

const readDecision = Effect.fn("Decisions.readDecision")(function* ({ packages, path, read }: Tracked, file: string) {
  const owner = path.dirname(path.dirname(file));
  if (!HashSet.has(packages, owner)) {
    return Result.fail(
      `${file}  misplaced-file: decision files live directly under <package>/decisions/; ${owner} has no tracked package.json.`
    );
  }
  const text = yield* read(file);
  if (O.isNone(text)) return Result.fail(`${file}  invalid-file: missing from the working tree.`);
  const parts = yield* readDecisionFrontmatter(reader, path.basename(file), text.value);
  const anchored = (anchor: string) => {
    const [relative, name] = splitAnchor(anchor);
    return { anchor, name, target: path.join(owner, relative) };
  };
  return pipe(
    parts,
    Result.flatMap(({ body, frontmatter: { enforcedBy, governs, title } }) =>
      O.match(bodyProblem(body), {
        onNone: () =>
          Result.succeed({
            file,
            title,
            governs: A.map(governs, anchored),
            enforcedBy: A.map(
              A.filter(enforcedBy, (rule) => !LINT_ENFORCER.test(rule)),
              anchored
            ),
            unenforced: A.isReadonlyArrayEmpty(enforcedBy),
          }),
        onSome: Result.fail,
      })
    ),
    Result.mapError((message) => `${file}  invalid-file: ${message}`)
  );
});

const readDecisions = Effect.fn("Decisions.readDecisions")(function* (repo: Tracked) {
  const files = A.filter(repo.files, (file) => DECISION_FILE.test(file));
  const outcomes = yield* Effect.forEach(files, (file) => readDecision(repo, file), READ);
  const [decisions, problems] = A.separate(outcomes);
  return { decisions, files, problems };
});

const goalOutcomes = Effect.fn("Decisions.goalOutcomes")(function* ({ files, path, read }: Tracked) {
  return yield* Effect.forEach(
    A.filter(files, (file) => GOAL_DECISION_FILE.test(file)),
    Effect.fnUntraced(function* (file) {
      const text = yield* read(file);
      if (O.isNone(text)) return O.some(`${file}  invalid-file: missing from the working tree.`);
      const parts = yield* readDecisionFrontmatter(goalReader, path.basename(file), text.value);
      return O.map(Result.getFailure(parts), (message) => `${file}  invalid-file: ${message}`);
    }),
    READ
  );
});

const FIELDS = {
  governs: { kind: "unresolved-anchor", what: "top-level declaration", names: governableNames },
  enforcedBy: { kind: "unresolved-enforcer", what: "describe/it/test call title", names: testTitles },
} as const;

const nameResolver = Effect.fn("Decisions.nameResolver")(function* (
  repo: Tracked,
  field: keyof typeof FIELDS,
  target: string
) {
  const { names, what } = FIELDS[field];
  const refuse = (message: string) => () => O.some(`${target} ${message}`);
  if (!SOURCE_FILE.test(target) && (field === "enforcedBy" || !KEYED_FILE.test(target))) {
    return refuse("is not a TypeScript or JavaScript file.");
  }
  if (!HashSet.has(repo.tracked, target)) return refuse("is not a tracked file.");
  const text = yield* repo.read(target);
  if (O.isNone(text)) return refuse("is missing from the working tree.");
  const parsed = names({ file: target, text: text.value });
  if (O.isNone(parsed)) return refuse("cannot be parsed.");
  const known = HashSet.fromIterable(parsed.value);
  return (name: string) =>
    HashSet.has(known, name) ? O.none<string>() : O.some(`${target} has no ${what} named "${name}".`);
});

const anchorProblems = Effect.fn("Decisions.anchorProblems")(function* (
  repo: Tracked,
  decisions: Effect.Success<ReturnType<typeof readDecisions>>["decisions"],
  field: keyof typeof FIELDS
) {
  const anchors = A.flatMap(decisions, (decision) =>
    A.map(decision[field], (anchor) => ({ ...anchor, file: decision.file }))
  );
  const problems = yield* Effect.forEach(
    R.toEntries(A.groupBy(anchors, ({ target }) => target)),
    Effect.fnUntraced(function* ([target, rows]) {
      const unresolved = yield* nameResolver(repo, field, target);
      return A.flatMap(rows, ({ anchor, file, name }) =>
        A.map(
          O.toArray(unresolved(name)),
          (message) => `${file}  ${FIELDS[field].kind}: ${field} ${anchor}: ${message}`
        )
      );
    }),
    READ
  );
  return A.flatten(problems);
});

const pointerOutcomes = Effect.fn("Decisions.pointerOutcomes")(function* (
  repo: Tracked,
  slugs: HashSet.HashSet<string>
) {
  const outcomes = yield* Effect.forEach(
    A.filter(repo.files, (file) => SOURCE_FILE.test(file)),
    Effect.fnUntraced(function* (file) {
      const text = yield* repo.read(file);
      const owner = repo.ownerOf(file);
      return A.map(
        pointersIn(
          file,
          O.getOrElse(text, () => "")
        ),
        ({ line, slug }) => {
          const wanted = repo.path.join(owner, "decisions", `<YYYY-MM-DD>-${slug}.md`);
          return HashSet.has(slugs, `${owner} ${slug}`)
            ? O.none<string>()
            : O.some(`${file}:${line}  unresolved-pointer: decision: ${slug} names no tracked ${wanted}.`);
        }
      );
    }),
    READ
  );
  return A.flatten(outcomes);
});

/**
 * Check every decision file, the names in it, and every `// decision: <slug>` comment in tracked source.
 *
 * **Details**
 *
 * Decision files belong to the root or to a package below `packages/`, `apps/` or `tools/`. A pointer can stand on
 * its own line or after code; the same text in a string, JSX text or JSDoc is not a pointer.
 *
 * `governs` can hold every name {@link governableNames} gives.
 *
 * A goal decision, `goals/<slug>/decisions/<YYYY-MM-DD>-<topic>.md`, needs only a title, a date and a reversal.
 *
 * **Example** (Check the repository)
 *
 * ```ts import.meta.vitest name="Check the repository"
 * import * as Effect from "effect/Effect"
 * import { checkDecisions } from "@beep/repo-cli/commands/Decisions"
 *
 * Effect.isEffect(checkDecisions(".")) // => true
 * ```
 *
 * @param cwd - Any directory inside the repository.
 * @returns The counts, and one sorted `<file>  <kind>: <message>` line per problem.
 * @category use-cases
 * @since 0.0.0
 */
export const checkDecisions = Effect.fn("Decisions.checkDecisions")(function* (cwd: string) {
  const repo = yield* loadTracked(cwd);
  const { decisions, files, problems } = yield* readDecisions(repo);
  const slugs = A.groupBy(files, (file) => {
    const slug = DATED_SLUG.exec(repo.path.basename(file))?.[1] ?? file;
    return `${repo.path.dirname(repo.path.dirname(file))} ${slug}`;
  });
  const duplicates = A.flatMap(R.values(slugs), ([, ...others]) =>
    A.map(others, (file) => `${file}  duplicate-slug: another decision file in this package has the same slug.`)
  );
  const governs = yield* anchorProblems(repo, decisions, "governs");
  const enforcers = yield* anchorProblems(repo, decisions, "enforcedBy");
  const pointers = yield* pointerOutcomes(repo, HashSet.fromIterable(R.keys(slugs)));
  const goals = yield* goalOutcomes(repo);
  return {
    goalDecisions: A.length(goals),
    decisions: A.length(decisions),
    unenforced: A.length(A.filter(decisions, ({ unenforced }) => unenforced)),
    pointers: A.length(pointers),
    problems: A.sort(
      [...problems, ...duplicates, ...governs, ...enforcers, ...A.getSomes([...pointers, ...goals])],
      Order.String
    ),
  };
});

/**
 * The decisions whose `governs` names a queried file, or a queried `path#declaration`.
 *
 * **Example** (List the decisions for a file)
 *
 * ```ts import.meta.vitest name="List the decisions for a file"
 * import * as Effect from "effect/Effect"
 * import { decisionsFor } from "@beep/repo-cli/commands/Decisions"
 *
 * Effect.isEffect(decisionsFor(".", ["package.json"])) // => true
 * ```
 *
 * @param cwd - Any directory inside the repository; the queries are relative to it.
 * @param queries - `path` or `path#declaration` entries.
 * @returns Each matching decision's file and title, with the `path#declaration` entries that matched.
 * @category use-cases
 * @since 0.0.0
 */
export const decisionsFor = Effect.fn("Decisions.decisionsFor")(function* (
  cwd: string,
  queries: ReadonlyArray<string>
) {
  const repo = yield* loadTracked(cwd);
  const { decisions } = yield* readDecisions(repo);
  const wanted = A.map(queries, (query) => {
    const [file, name] = splitAnchor(query);
    return { name, target: repo.path.relative(repo.root, repo.path.resolve(cwd, file)) };
  });
  return A.flatMap(decisions, ({ file, governs, title }) => {
    const matched = A.filter(governs, ({ name, target }) =>
      A.some(wanted, (query) => query.target === target && (query.name === "" || query.name === name))
    );
    const entries = A.map(matched, ({ name, target }) => `${target}#${name}`);
    return A.isReadonlyArrayNonEmpty(entries) ? [{ file, title, governs: entries }] : [];
  });
});
