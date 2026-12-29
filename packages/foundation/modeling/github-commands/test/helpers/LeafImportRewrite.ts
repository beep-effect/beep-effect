import * as A from "effect/Array"
import { pipe } from "effect/Function"
import * as HashMap from "effect/HashMap"
import * as O from "effect/Option"
import * as Order from "effect/Order"
import * as R from "effect/Record"
import * as Result from "effect/Result"
import * as S from "effect/Schema"
import * as Str from "effect/String"

export const LEAF_EXPORTS: R.ReadonlyRecord<string, A.NonEmptyReadonlyArray<string>> = {
  "@beep/github-commands/CommandNeutralizer": ["CommandNeutralizer"],
  "@beep/github-commands/WorkflowCommand": ["AnnotationProperties", "WorkflowCommand"]
}

export const LeafImportRefusal = S.TaggedStruct("LeafImportRefusal", {
  reason: S.Literals([
    "unsupported-form",
    "empty-import",
    "unsupported-member",
    "unknown-symbol",
    "leaf-already-imported"
  ]),
  line: S.Int,
  detail: S.String
})

export type LeafImportRefusal = typeof LeafImportRefusal.Type

export const LeafImportRewrite = S.Struct({
  text: S.String,
  declarations: S.Int
})

export type LeafImportRewrite = typeof LeafImportRewrite.Type

const ROOT_LITERAL = /(["'])@beep\/github-commands\1/g

const ROOT_IMPORT =
  /^import(?<typeOnly>[ \t]+type)?[ \t]*\{(?<members>[^{}]*)\}[ \t]*from[ \t]*(?<quote>["'])@beep\/github-commands\k<quote>(?<semicolon>;?)/gm

const MEMBER = /^(?<typeOnly>type\s+)?(?<name>[A-Za-z_$][\w$]*)(?:\s+as\s+(?<alias>[A-Za-z_$][\w$]*))?$/

const leafOf = HashMap.fromIterable(
  A.flatMap(R.toEntries(LEAF_EXPORTS), ([leaf, names]) => A.map(names, (name) => [name, leaf] as const))
)

const Span = S.Struct({
  start: S.Int,
  end: S.Int,
  line: S.Int,
  groups: S.Record(S.String, S.UndefinedOr(S.String))
})

type Span = typeof Span.Type

const spansOf = (text: string, pattern: RegExp): ReadonlyArray<Span> =>
  A.getSomes(
    A.map(A.fromIterable(Str.matchAll(pattern)(text)), (match) =>
      O.map(O.fromUndefinedOr(match.index), (start) =>
        Span.make({
          start,
          end: start + Str.length(match[0]),
          line: A.length(Str.split("\n")(Str.slice(0, start)(text))),
          groups: match.groups ?? {}
        })
      )
    )
  )

const refuse = (reason: LeafImportRefusal["reason"], line: number, detail: string) =>
  LeafImportRefusal.make({ reason, line, detail })

const group = (span: Span, key: string): string => span.groups[key] ?? ""

const LeafMember = S.Struct({ leaf: S.String, text: S.String })

type LeafMember = typeof LeafMember.Type

const leafMember = (line: number, raw: string): Result.Result<LeafMember, LeafImportRefusal> =>
  pipe(
    Str.match(MEMBER)(raw),
    O.flatMapNullishOr((match) => match.groups),
    O.match({
      onNone: () => Result.fail(refuse("unsupported-member", line, raw)),
      onSome: ({ alias, name = "", typeOnly }) =>
        O.match(HashMap.get(leafOf, name), {
          onNone: () => Result.fail(refuse("unknown-symbol", line, name)),
          onSome: (leaf) =>
            Result.succeed(
              LeafMember.make({
                leaf,
                text: `${typeOnly === undefined ? "" : "type "}${name}${alias === undefined ? "" : ` as ${alias}`}`
              })
            )
        })
    })
  )

const leafDeclarations = (
  text: string,
  span: Span
): Result.Result<string, A.NonEmptyReadonlyArray<LeafImportRefusal>> => {
  const raws = A.filter(A.map(Str.split(",")(group(span, "members")), Str.trim), Str.isNonEmpty)
  if (A.isReadonlyArrayEmpty(raws))
    return Result.fail([refuse("empty-import", span.line, Str.slice(span.start, span.end)(text))])
  const [members, refusals] = A.separate(A.map(raws, (raw) => leafMember(span.line, raw)))
  const quote = group(span, "quote")
  const byLeaf = A.sort(
    R.toEntries(A.groupBy(members, ({ leaf }) => leaf)),
    Order.mapInput(Order.String, ([leaf]: readonly [string, unknown]) => leaf)
  )
  const present = A.filterMap(byLeaf, ([leaf]) =>
    Str.includes(`${quote}${leaf}${quote}`)(text)
      ? Result.succeed(refuse("leaf-already-imported", span.line, leaf))
      : Result.failVoid
  )
  return A.match([...refusals, ...present], {
    onNonEmpty: Result.fail,
    onEmpty: () =>
      Result.succeed(
        A.join(
          A.map(
            byLeaf,
            ([leaf, leafMembers]) =>
              `import${group(span, "typeOnly") === "" ? "" : " type"} { ${A.join(
                A.map(leafMembers, ({ text: member }) => member),
                ", "
              )} } from ${quote}${leaf}${quote}${group(span, "semicolon")}`
          ),
          "\n"
        )
      )
  })
}

export const rewriteLeafImports = (
  text: string
): Result.Result<LeafImportRewrite, A.NonEmptyReadonlyArray<LeafImportRefusal>> => {
  const declarations = spansOf(text, ROOT_IMPORT)
  const strays = A.map(
    A.filter(
      spansOf(text, ROOT_LITERAL),
      ({ start }) => !A.some(declarations, (declaration) => start >= declaration.start && start < declaration.end)
    ),
    ({ line }) => refuse("unsupported-form", line, Str.trim(A.getUnsafe(Str.split("\n")(text), line - 1)))
  )
  const [replacements, refusals] = A.separate(A.map(declarations, (declaration) => leafDeclarations(text, declaration)))
  return A.match([...strays, ...A.flatten(refusals)], {
    onNonEmpty: Result.fail,
    onEmpty: () =>
      Result.succeed(
        LeafImportRewrite.make({
          text: A.reduceRight(
            A.zip(declarations, replacements),
            text,
            (rewritten, [{ end, start }, replacement]) =>
              `${Str.slice(0, start)(rewritten)}${replacement}${Str.slice(end)(rewritten)}`
          ),
          declarations: A.length(declarations)
        })
      )
  })
}
