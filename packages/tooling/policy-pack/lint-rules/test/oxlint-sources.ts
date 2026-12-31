/**
 * Inline oxlint rule fixture sources.
 *
 * Each oxlint rule carries a list of `invalid` cases (each expected to produce `count`
 * findings) and `valid` cases (expected to be silent). Sources are inline strings — not
 * on-disk fixtures — so the intentional violations never get linted/parsed by Oxfmt, tsc,
 * or the repo's own lint lanes; the harness writes each to a temp file before running oxlint.
 *
 * A case may set `filename` when the rule's behavior depends on the path: the
 * `*.test.ts` gate of `no-manual-effect-runtime-in-tests`, and the host-process reference
 * file exemption of `no-global-process-runtime`, the production/host gates of
 * `no-direct-process-io`, and the domain package gate of `no-exported-data-type-in-domain`.
 */

import * as A from "effect/Array"
import * as Str from "effect/String"

import type { OxlintRule } from "./oxlint-harness.ts"

type OxlintCase = {
  readonly scenario?: string
  readonly source: string
  readonly count: number
  readonly filename?: string
  readonly fixedSource?: string
  readonly supportingFiles?: ReadonlyArray<readonly [path: string, source: string]>
}

export type OxlintRuleSources = {
  readonly invalid: ReadonlyArray<OxlintCase>
  readonly valid: ReadonlyArray<OxlintCase>
}

const lines = (...parts: ReadonlyArray<string>): string => A.join(parts, "\n")

const HOST_PROCESS_SUFFIX_MATCHED_PATH = "packages/foundation/modeling/utils/src/HostProcess.ts"

const DOMAIN_MODEL_PATH = "packages/law-practice/domain/src/values/Widget/Widget.model.ts"
const commandFile = "packages/review/domain/src/Batch/commands/RecordVerdict.command.ts"
const eventFile = "packages/review/domain/src/Batch/events/VerdictRecorded.event.ts"
const domainImport = 'import * as D from "@alchemy.run/domain"'
const verdictCommand = lines(domainImport, 'export class Command extends D.Command("RecordVerdict", {}) {}')
const verdictEvent = lines(domainImport, 'export class Event extends D.Event("VerdictRecorded", {}) {}')
const batchFile = "packages/review/domain/src/Batch/Batch.aggregate.ts"
const batchAggregate = lines(domainImport, 'export class Batch extends D.Aggregate("Batch", {}) {}')
const decisionFile = "packages/review/domain/src/Batch/Accept.decision.ts"
const decision = lines(domainImport, "export class Accept extends D.Decision(Record.Command, {}) {}")
const failure = 'class Failure extends D.Rejection("Failure", {}) {}'
const decide = "export const decide = () => []"
const placedBlocks = [
  ["Api", "api"],
  ["View", "view"],
  ["Stream", "stream"],
  ["Query", "query"],
  ["Projection", "projection"],
  ["Policy", "policy"],
  ["Saga", "saga"],
  ["Rewrite", "rewrite"],
  ["Compaction", "compaction"],
  ["Model", "model"],
  ["ExternalSystem", "external"]
]
const externalSystem = lines(domainImport, 'class Mail extends D.ExternalSystem("Mail", {}) {}')
const apiFile = "packages/review/domain/src/Replay.api.ts"
const replayApi = lines(
  'import { Api as Expose } from "@alchemy.run/domain"',
  'class Replay extends Expose("ReplayApi", { model: Review }) {}'
)
const actorContext = 'export class Actor extends D.RequestContext<Actor>()("Matters/Actor", ActorSchema) {}'
const actorFile = "packages/matters/domain/src/Actor/Actor.context.ts"
const namedActor = lines(
  'import { RequestContext as Current } from "@alchemy.run/domain"',
  'class Actor extends Current<Actor>()("Matters/Actor", ActorSchema) {}'
)
const namedQuery = lines(
  'import { Query as Read } from "@alchemy.run/domain"',
  'class Open extends Read("Open", {}) {}'
)

export const OXLINT_SOURCES: {
  readonly [K in Exclude<OxlintRule, import("@beep/lint-rules/oxlint-docs").DocsRuleId>]: OxlintRuleSources
} = {
  "no-cause-coercion": {
    invalid: [
      { source: 'globalThis[`String`](err?.[`cause`]); String(err["cause" as const])', count: 2 },
      { source: 'globalThis.String(cause); globalThis?.["String"](err.cause)', count: 2 },
      { source: "String(cause); String(error.cause)", count: 2 },
      { source: 'String((error?.["cause"] as unknown)!); (String)(cause, extra)', count: 2 },
      { source: '`failed: ${cause} ${err.cause} ${err?.["cause"]}`', count: 3 }
    ],
    valid: [
      { source: "String(); String(err.message); String(err[cause]); String(Cause.pretty(cause))", count: 0 },
      { source: "function run(String) { return String(cause) }", count: 0 },
      {
        source: "String(err[`cause${suffix}`]); String(err[cause as string]); globalThis[`String${suffix}`](cause)",
        count: 0
      },
      { source: "function run(globalThis) { return globalThis.String(cause) }", count: 0 },
      {
        source: "local.String(cause); getTools().String(cause); getFactory()(cause); globalThis[method](cause)",
        count: 0
      },
      { source: "tag`raw ${cause}`; `${Cause.pretty(cause)} ${cause.message}`", count: 0 }
    ]
  },
  "direction-classes": {
    invalid: [
      {
        filename: "apps/site/src/Alignment.tsx",
        source: 'const view = <p className={alignment === "text-left" ? "text-right" : "text-end"} />',
        count: 1
      },
      {
        filename: "apps/site/src/Concatenation.tsx",
        source: 'const view = <p className={"pl-2 " + extra} />',
        count: 1
      },
      {
        filename: "apps/site/src/Destructured.tsx",
        source: 'const [face] = ["text-left"]; const view = <span className={face} />',
        count: 1
      },
      {
        filename: "apps/site/src/Page.tsx",
        source: 'const view = <p className="absolute right-2 hover:pl-2 md:text-left" />',
        count: 3
      },
      {
        filename: "packages/foundation/ui-system/ui/src/components/Button.component.tsx",
        source: 'cva("has-data-[icon=inline-start]:pl-1.5", { variants: { size: {sm: "rounded-tr-lg"} } })',
        count: 2
      },
      {
        filename: "packages/review/web/src/Panel.tsx",
        source:
          'cn("float-right", "clear-left", "scroll-ml-2", "left-[length:var(--x)]", {"hover:[margin-left:1rem]": active})',
        count: 5
      },
      {
        filename: "apps/site/src/Layout.ts",
        source: "const styles = `hover:-mr-2 ${active} md:text-left border-r rounded-tl-lg ps-2 text-end`",
        count: 4
      },
      {
        filename: "apps/site/src/Direction.tsx",
        source: 'const faces = { numeric: "text-right" }; const view = <span className={faces[look]} />',
        count: 1
      },
      {
        filename: "apps/site/src/Options.ts",
        source: 'const options = { classNames: ["focus:!left-1/2", "lg:pl-hero-inset", "border-r-2!"] }',
        count: 3
      }
    ],
    valid: [
      {
        filename: "apps/site/src/Compare.tsx",
        source: 'const view = <p className={alignment === "text-left" ? "text-start" : "text-end"} />',
        count: 0
      },
      {
        filename: "apps/site/src/CompareAlias.tsx",
        source:
          'const marker = "text-right"; const view = cn(marker !== alignment && "text-start", `pl-2` == value && "ps-2")',
        count: 0
      },
      {
        filename: "apps/site/src/Labels.tsx",
        source: 'const { label } = { label: "text-right" }; const view = <span title={label} />',
        count: 0
      },
      {
        filename: "apps/site/src/View.tsx",
        source:
          'const label = "text-left"; const view = <p title="left-4" className="end-2 ps-1 text-start" />; cn("left-hand")',
        count: 0
      },
      { filename: "packages/review/domain/src/styles.ts", source: 'const styles = "text-right"', count: 0 },
      { filename: "apps/site/src/Layout.test.tsx", source: 'cn("left-2")', count: 0 },
      {
        filename: "apps/site/src/Other.tsx",
        source: 'const unrelated = { label: "text-right" }; console.log(unrelated.label)',
        count: 0
      }
    ]
  },
  "component-names": {
    invalid: [
      {
        filename: "apps/site/src/Home.screen.tsx",
        source:
          "const label = 1; export function Home() { function Panel() {} const Skeleton = () => null; const helper = () => 0 }",
        count: 2
      },
      { filename: "apps/site/src/Home.screen.tsx", source: "export default function() {}", count: 1 },
      {
        filename: "apps/site/src/Home.screen.tsx",
        source: "export const Home = () => { const Card = function() {}; const value = 1 }",
        count: 1
      },
      { filename: "apps/site/src/components/Nav.tsx", source: "export function Nav() {}", count: 1 },
      {
        filename: "packages/foundation/ui-system/ui/src/components/button.tsx",
        source: "export function Button() {}",
        count: 1
      },
      { filename: "apps/site/src/Home.screen.tsx", source: "function Home() {} function HomePanel() {}", count: 1 },
      { filename: "apps/site/src/nav.component.tsx", source: "export function Nav() {}", count: 1 },
      { filename: "apps/site/src/Nav.component.tsx", source: "export const Navigation = () => null", count: 1 },
      {
        filename: "apps/site/src/Nav.component.tsx",
        source: "function Nav() {} function Navigation() {} function Other() {}",
        count: 2
      },
      { filename: "apps/site/src/Nav.component.tsx", source: "export function Nav({id}: {id:string}) {}", count: 1 },
      {
        filename: "apps/site/src/Nav.component.tsx",
        source: "type NavProps = {}; export function Nav(props: Wrong) {}",
        count: 1
      },
      {
        filename: "packages/foundation/ui-system/ui/src/components/Button.component.tsx",
        source: "import type {ButtonProps} from './props'; export const Button = (props:ButtonProps)=>null",
        count: 1
      },
      { filename: "apps/site/src/Nav.component.tsx", source: "export function Nav(props) {}", count: 1 }
    ],
    valid: [
      { filename: "apps/site/src/app/page.tsx", source: "export default function Page() {}", count: 0 },
      { filename: "apps/site/test/components/Nav.tsx", source: "export function Nav() {}", count: 0 },
      {
        filename: "apps/site/src/Home.screen.tsx",
        source: "interface HomeProps {} export default function Home(props: HomeProps) {}",
        count: 0
      },
      {
        filename: "packages/foundation/ui-system/ui/src/components/Button.component.tsx",
        source:
          "export type ButtonProps = {}; function Button(props: ButtonProps = {}) {} const ButtonGroup = function() {}; export {Button, ButtonGroup}",
        count: 0
      },
      {
        filename: "apps/site/src/components/Nav.component.tsx",
        source:
          "class NavProps {} export const Nav = (props:S.Struct.Type<typeof NavProps.fields>)=>null; const helper=()=>0",
        count: 0
      }
    ]
  },
  "model-role-imports": {
    valid: [
      { filename: batchFile, source: 'import * as LockBatch from "./lock-batch.command.ts"', count: 0 },
      {
        filename: batchFile,
        source: lines(
          'import * as RecordVerdict from "./RecordVerdict.command.ts"',
          'import { decide, Event } from "./RecordVerdict.command.ts"',
          'import { evolve } from "./Recorded.event.ts"',
          "export const value = RecordVerdict.Command"
        ),
        count: 0
      },
      {
        filename: "packages/review/domain/test/Batch.ts",
        source: lines(
          'import type * as Recorded from "./Recorded.event"',
          'import { Command } from "./Recorded.event"',
          'import { Event } from "./Recorded.event.test.ts"'
        ),
        count: 0
      },
      ...A.map(
        [
          "host/test/Batch.ts",
          "domain/src/Batch.spec.ts",
          "domain/src/Batch.test.ts",
          "domain/test/Batch.d.ts",
          "domain/src/Batch.d.mts",
          "other/src/Batch.ts"
        ],
        (path) => ({
          filename: `packages/review/${path}`,
          source: 'import { Command } from "./Lock.command.ts"',
          count: 0
        })
      )
    ],
    invalid: [
      { filename: batchFile, source: 'import * as Verdict from "./RecordVerdict.command.ts"', count: 1 },
      {
        filename: "packages/review/domain/test/Batch.test.ts",
        source: 'import type * as Recorded from "@beep/review-domain/Batch/VerdictRecorded.event"',
        count: 1
      },
      { filename: batchFile, source: 'import { Command as Lock, decide } from "./Lock.command.ts"', count: 1 },
      {
        filename: "packages/review/contract/src/Batch.ts",
        source: 'import type { Event } from "./Recorded.event.js"',
        count: 1
      },
      {
        filename: "packages/review/host/src/Batch.ts",
        source: 'import { type Command } from "@beep/review-domain/Batch/Lock.command"',
        count: 1
      },
      {
        filename: "packages/review/web/src/Batch.tsx",
        source: 'import { "Event" as Recorded } from "./Recorded.event.mts"',
        count: 1
      },
      {
        filename: "packages/review/local/src/Batch.cts",
        source: 'import { Command } from "./Lock.command.cjs"',
        count: 1
      },
      {
        filename: "packages/review/domain/test/Batch.test.ts",
        source: lines(
          'import { Command, decide as run } from "./Lock.command.ts"',
          'import { Event, evolve } from "./Recorded.event.ts"'
        ),
        count: 4
      },
      {
        filename: "packages/review/domain/test/helpers.ts",
        source: 'import { evolve } from "./Recorded.event.ts"',
        count: 1
      }
    ]
  },
  "model-role-exports": {
    valid: [
      {
        filename: "packages/review/host/src/Queue.adapter.ts",
        source: lines(domainImport, "declare const make: Factory", "const [item] = D", "class Local extends make() {}"),
        count: 0
      },
      {
        filename: commandFile,
        source: lines(
          domainImport,
          "const { Command: make, ...other } = D",
          'export class Command extends make("RecordVerdict", {}) {}',
          decide
        ),
        count: 0
      },
      {
        filename: "packages/review/host/src/Queue.adapter.ts",
        source: lines(domainImport, "const { [Command]: make } = D", 'class Local extends make("Local", {}) {}'),
        count: 0
      },
      {
        filename: commandFile,
        source: lines(
          domainImport,
          "const Domain = D",
          'const make = Domain["Command"]',
          'export class Command extends make("RecordVerdict", {}) {}',
          decide
        ),
        count: 0
      },
      {
        filename: "packages/review/host/src/Queue.adapter.ts",
        source: lines(domainImport, "const make = Other.Command", 'class Local extends make("Local", {}) {}'),
        count: 0
      },
      ...A.map(placedBlocks, ([maker, suffix]) => ({
        filename: `packages/review/domain/src/Batch/Batch.${suffix}.ts`,
        source: lines(domainImport, `class Batch extends D.${maker}("Batch", {}) {}`),
        count: 0
      })),
      { filename: "packages/intake/contract/src/Mail.external.ts", source: externalSystem, count: 0 },
      { filename: actorFile, source: lines(domainImport, actorContext), count: 0 },
      { filename: actorFile, source: namedActor, count: 0 },
      {
        filename: batchFile,
        source: lines(batchAggregate, "class Other extends Local.RequestContext<Other>()() {}"),
        count: 0
      },
      { filename: "packages/review/domain/src/Open.query.ts", source: namedQuery, count: 0 },
      { filename: batchFile, source: batchAggregate, count: 0 },
      {
        filename: decisionFile,
        source: lines(domainImport, failure, "export class Accept extends D.Decision(Record.Command, {}) {}"),
        count: 0
      },
      { filename: batchFile, source: "export {}", count: 0 },
      { filename: decisionFile, source: lines(decision, "class Other extends Local.Query() {}"), count: 0 },
      {
        filename: "packages/review/domain/src/Batch/Batch.decision.ts",
        source: lines(domainImport, 'export class Batch extends D.Decision("Batch", {}) {}'),
        count: 0
      },
      {
        filename: "packages/review/domain/src/Batch/Batch.view.ts",
        source: lines(verdictEvent, 'class Batch extends D.View("Batch", {}) {}'),
        count: 0
      },
      {
        filename: "packages/review/domain/src/Batch/Batch.stream.ts",
        source: lines(verdictEvent, 'class Batch extends D.Stream("Batch", {}) {}'),
        count: 0
      },
      { filename: "packages/review/domain/src/Batch/Batch.test.ts", source: verdictCommand, count: 0 },
      { filename: "packages/review/domain/src/Batch/Batch.spec.tsx", source: verdictEvent, count: 0 },
      { filename: "packages/review/domain/src/Batch/Batch.d.mts", source: batchAggregate, count: 0 },
      {
        filename: "packages/review/domain/src/Batch/Batch.ts",
        source: 'class Local extends Other.Command("Other", {}) {}',
        count: 0
      },
      {
        filename: batchFile,
        source: lines(batchAggregate, 'class Failure extends D.Rejection("Failure", {}) {}'),
        count: 0
      },
      {
        filename: commandFile,
        source: lines(
          'import { Command as Make } from "@alchemy.run/domain"',
          'export class Command extends (Make as typeof Make)("RecordVerdict", {}) {}',
          decide
        ),
        count: 0
      },
      {
        filename: commandFile,
        source: lines(verdictCommand, "export default function run() {}", "export { run as decide }"),
        count: 0
      },
      { filename: commandFile, source: lines(verdictCommand, "export const { decide } = handlers"), count: 0 },
      {
        filename: eventFile,
        source: lines(verdictEvent, "const { handlers: [, apply = fallback] } = model", "export { apply as evolve }"),
        count: 0
      },
      {
        filename: eventFile,
        source: lines(verdictEvent, "export const { update: evolve, ...others } = handlers"),
        count: 0
      },
      {
        filename: commandFile,
        source: lines(verdictCommand, decide, 'class Recorded extends D.Event("Recorded", {}) {}'),
        count: 0
      },
      {
        filename: eventFile,
        source: lines(
          'import { Rejection, Event as Make } from "@alchemy.run/domain"',
          'class Recorded extends Make("VerdictRecorded", {}) {}',
          "function apply() {}",
          "export {Recorded as Event, apply as evolve}"
        ),
        count: 0
      },
      { filename: "packages/review/contract/src/commands/RecordVerdict.command.ts", source: verdictCommand, count: 0 },
      { filename: "packages/tooling/tool/cli/src/commands/Run/Run.command.ts", source: "export {}", count: 0 },
      { filename: apiFile, source: replayApi, count: 0 },
      { filename: "packages/review/host/src/Review.cli.ts", source: "class Reader extends Other.Api() {}", count: 0 },
      {
        filename: "packages/review/host/src/Journal.host.ts",
        source: 'import * as C from "effect/Context"; class Journal extends C.Service<Journal>()("Journal") {}',
        count: 0
      },
      {
        filename: "packages/review/domain/src/Close.saga.ts",
        source: lines(domainImport, 'class Close extends D.Saga("Close", {}) {}', failure),
        count: 0
      },
      { filename: eventFile, source: lines(verdictEvent, "export function evolve() {}"), count: 0 },
      {
        filename: commandFile,
        source: lines(verdictCommand, decide, 'class Unrelated extends Local.Command("Other", {}) {}'),
        count: 0
      }
    ],
    invalid: [
      {
        filename: "packages/review/host/src/Queue.adapter.ts",
        source: lines(domainImport, "const make = D.Command", 'class Local extends make("Local", {}) {}'),
        count: 1
      },
      {
        filename: commandFile,
        source: lines(
          verdictCommand,
          decide,
          'import { Service as Port } from "effect/Context"',
          "export const make = Port",
          'class Store extends make<Store, {}>()("Store") {}'
        ),
        count: 1
      },
      ...A.map(placedBlocks, ([maker]) => ({
        filename: "packages/review/domain/src/Batch/Batch.value.ts",
        scenario: `misplaced ${maker}`,
        source: lines(domainImport, `class Batch extends D.${maker}("Batch", {}) {}`),
        count: 1
      })),
      { filename: "packages/review/domain/src/Open.view.ts", source: namedQuery, count: 2 },
      { filename: "packages/review/host/src/Review.cli.ts", source: verdictCommand, count: 1 },
      { filename: "packages/review/host/src/VerdictJournal.host.ts", source: replayApi, count: 1 },
      { filename: "packages/review/web/src/Client.tsx", source: namedQuery, count: 1 },
      { filename: "packages/review/local/src/Client.ts", source: externalSystem, count: 1 },
      { filename: "packages/matters/domain/src/Matters.model.ts", source: replayApi, count: 1 },
      { filename: "packages/review/contract/src/Replay.api.ts", source: replayApi, count: 1 },
      { filename: apiFile, source: "export {}", count: 1 },
      { filename: apiFile, source: lines(replayApi, 'class Second extends Expose("Second", {}) {}'), count: 1 },
      { filename: apiFile, source: lines(replayApi, domainImport, failure), count: 1 },
      {
        filename: apiFile,
        source: lines(
          replayApi,
          'import * as C from "effect/Context"; class Store extends C.Service<Store>()("Store") {}'
        ),
        count: 1
      },
      {
        filename: "packages/review/domain/src/Open.query.ts",
        source: lines(namedQuery, 'class More extends Read("More", {}) {}'),
        count: 1
      },
      { filename: "packages/review/domain/src/Old.projection.ts", source: "export {}", count: 1 },
      { filename: "packages/review/contract/src/Mail.external.ts", source: "export {}", count: 1 },
      { filename: actorFile, source: "export {}", count: 1 },
      { filename: decisionFile, source: lines(decision, 'class Link extends D.Relation("Link", {}) {}'), count: 1 },
      { filename: "packages/matters/domain/src/Matters.model.ts", source: namedActor, count: 1 },
      { filename: "packages/matters/contract/src/Actor.context.ts", source: namedActor, count: 1 },
      { filename: commandFile, source: lines(verdictCommand, decide, actorContext), count: 1 },
      { filename: "packages/review/contract/src/Open.query.ts", source: namedQuery, count: 1 },
      { filename: eventFile, source: lines(verdictEvent, "export function evolve() {}", namedQuery), count: 1 },
      {
        filename: batchFile,
        source: lines(batchAggregate, 'class Other extends D.Aggregate("Other", {}) {}'),
        count: 1
      },
      { filename: batchFile, source: lines(batchAggregate, 'class Totals extends D.View("Totals", {}) {}'), count: 1 },
      {
        filename: batchFile,
        source: lines(
          batchAggregate,
          'import * as C from "effect/Context"',
          'class Store extends C.Service<Store, {}>()("Store") {}'
        ),
        count: 1
      },
      { filename: decisionFile, source: lines(domainImport, failure), count: 1 },
      {
        filename: decisionFile,
        source: lines(decision, "class Other extends D.Decision(Lock.Command, {}) {}"),
        count: 1
      },
      { filename: decisionFile, source: lines(decision, 'class Totals extends D.Query("Totals", {}) {}'), count: 1 },
      { filename: decisionFile, source: lines(decision, 'class BatchApi extends D.Api("BatchApi", {}) {}'), count: 1 },
      {
        filename: eventFile,
        source: lines(verdictEvent, "export const evolve = apply", "class Save extends D.Command(tag, {}) {}"),
        count: 1
      },
      {
        filename: batchFile,
        source: lines(domainImport, "export default class extends D.Event(tag, {}) {}"),
        count: 1
      },
      {
        filename: "packages/review/domain/src/Batch/RecordVerdict.rules.ts",
        source: lines(verdictCommand, decide),
        count: 1
      },
      { filename: "packages/review/domain/src/Batch/Batch.ts", source: batchAggregate, count: 1 },
      { filename: "packages/review/contract/src/Batch.aggregate.ts", source: batchAggregate, count: 1 },
      { filename: "packages/review/contract/src/Batch.payload.cts", source: verdictCommand, count: 1 },
      {
        filename: batchFile,
        source: lines(batchAggregate, 'class Recorded extends D.Event("Recorded", {}) {}'),
        count: 1
      },
      {
        filename: batchFile,
        source: lines(batchAggregate, 'class Choice extends D.Decision("Choice", {}) {}'),
        count: 1
      },
      { filename: "packages/review/domain/src/Batch/Batch.view.ts", source: verdictEvent, count: 2 },
      { filename: "packages/review/domain/src/Batch/Batch.stream.ts", source: verdictEvent, count: 2 },
      {
        filename: "packages/review/domain/src/Batch/Batch.rules.mts",
        source: lines('import {Command as Make} from "@alchemy.run/domain"', "class Cmd extends Make(tag, {}) {}"),
        count: 1
      },
      {
        filename: commandFile,
        source: lines(verdictCommand, decide, 'class Batch extends D.Aggregate("Batch", {}) {}'),
        count: 1
      },
      { filename: eventFile, source: lines(verdictEvent, "export const [first, ...remaining] = handlers"), count: 1 },
      { filename: commandFile, source: lines(verdictCommand, "export default function decide() {}"), count: 1 },
      {
        filename: eventFile,
        source: lines(verdictEvent, "export const { evolve: other, ...otherHandlers } = handlers"),
        count: 1
      },
      {
        filename: commandFile,
        source: lines(verdictCommand, "const { decide } = handlers", "export type { decide }"),
        count: 1
      },
      {
        filename: "packages/review/domain/src/Batch/commands/Save.command.ts",
        source: lines(verdictCommand, decide),
        count: 1
      },
      { filename: commandFile, source: verdictCommand, count: 1 },
      { filename: eventFile, source: lines(verdictEvent, "export type evolve = string"), count: 1 },
      {
        filename: eventFile,
        source: lines(verdictEvent, "const evolve = () => 1", "export type { evolve }"),
        count: 1
      },
      {
        filename: commandFile,
        source: lines(
          verdictCommand,
          decide,
          'import * as Context from "effect/Context"',
          'export class Log extends Context.Service<Log, {}>()("Log") {}'
        ),
        count: 1
      },
      {
        filename: commandFile,
        source: lines(
          'import * as D from "@alchemy.run/domain"',
          'export class Save extends D.Command("RecordVerdict", {}) {}',
          decide
        ),
        count: 1
      },
      {
        filename: commandFile,
        source: lines(
          'import type * as D from "@alchemy.run/domain"',
          'export class Command extends D.Command("RecordVerdict", {}) {}',
          decide
        ),
        count: 1
      },
      {
        filename: eventFile,
        source: lines(
          'import * as D from "@alchemy.run/domain"',
          "export class Event extends D.Event(tag, {}) {}",
          "export const evolve = apply"
        ),
        count: 1
      },
      {
        filename: eventFile,
        source: lines(verdictEvent, "export const evolve = apply", 'class Extra extends D.Event("Other", {}) {}'),
        count: 3
      },
      {
        filename: eventFile,
        source: lines(verdictEvent, "export const evolve = apply", 'class Save extends D.Command("Save", {}) {}'),
        count: 1
      },
      { filename: commandFile, source: lines("export class Command {}", decide), count: 1 }
    ]
  },
  "model-file-folder": {
    invalid: [
      { filename: "packages/shared/domain/src/Batch.aggregate.ts", source: "export {}", count: 1 },
      { filename: "packages/shared/domain/src/commands/Record.command.ts", source: "export {}", count: 1 },
      { filename: "packages/shared/domain/src/Person.id.ts", source: "export {}", count: 1 },
      { filename: "packages/unshared/domain/src/Labels.vocab.ts", source: "export {}", count: 1 },
      { filename: "packages/review/host/src/internal/index.ts", source: "export {}", count: 1 },
      { filename: "packages/review/host/src/internal/Line.schema.ts", source: "export {}", count: 1 },
      { filename: "packages/review/web/src/Item/internal/identity.ts", source: "export {}", count: 1 },
      { filename: "packages/review/host/src/Item/bin.main.ts", source: "export {}", count: 1 },
      { filename: "packages/review/domain/src/Queue.gateway.ts", source: "export {}", count: 1 },
      { filename: "packages/review/domain/src/.aggregate.ts", source: "export {}", count: 1 },
      { filename: "packages/review/host/src/RecordVerdict.command.ts", source: "export {}", count: 1 },
      { filename: "packages/review/contract/src/events/VerdictRecorded.event.ts", source: "export {}", count: 1 },
      { filename: "packages/review/web/src/Queue.screen.ts", source: "export {}", count: 1 },
      { filename: "packages/review/web/src/Question.value.ts", source: "export {}", count: 1 },
      { filename: "packages/review/local/src/Queue.adapter.ts", source: "export {}", count: 1 },
      { filename: "packages/review/domain/src/Queue.unknown.ts", source: "export {}", count: 1 },
      { filename: "packages/review/domain/src/Queue.other.aggregate.ts", source: "export {}", count: 1 },
      { filename: "packages/shared/domain/src/identity/Shared/NewId.ts", source: "export {}", count: 1 },
      { filename: "packages/review/domain/src/Queue.task.ts", source: "export {}", count: 1 },
      { filename: "packages/review/domain/src/Batch/RecordVerdict.command.ts", source: "export {}", count: 1 },
      {
        filename: "packages/review/domain/src/Batch/events/nested/VerdictRecorded.event.mts",
        source: "export {}",
        count: 1
      },
      { filename: "packages/matters/contract/src/Matter.id.cts", source: "export {}", count: 1 },
      { filename: "packages/intake/domain/src/commands/Deadline.value.tsx", source: "export {}", count: 1 }
    ],
    valid: [
      { filename: "packages/shared/domain/src/Labels.vocab.ts", source: "export {}", count: 0 },
      { filename: "packages/shared/domain/src/values/Person.id.ts", source: "export {}", count: 0 },
      { filename: "packages/unshared/domain/src/Batch.aggregate.ts", source: "export {}", count: 0 },
      { filename: "packages/review/domain/src/Batch/commands/RecordVerdict.command.ts", source: "export {}", count: 0 },
      { filename: "packages/review/domain/src/Batch/events/VerdictRecorded.event.ts", source: "export {}", count: 0 },
      { filename: "packages/matters/contract/src/values/Matter.id.ts", source: "export {}", count: 0 },
      { filename: "packages/intake/domain/src/values/Deadline.value.ts", source: "export {}", count: 0 },
      { filename: "packages/review/domain/src/Batch/index.ts", source: "export {}", count: 0 },
      { filename: "packages/review/web/src/internal/identity.ts", source: "export {}", count: 0 },
      { filename: "packages/review/domain/src/Item/internal/applyEvent.ts", source: "export {}", count: 0 },
      { filename: "packages/review/host/src/bin.main.ts", source: "export {}", count: 0 },
      { filename: "packages/review/web/src/Queue.screen.tsx", source: "export {}", count: 0 },
      { filename: "packages/review/web/src/values/Question.value.ts", source: "export {}", count: 0 },
      { filename: "packages/review/host/src/Queue.adapter.ts", source: "export {}", count: 0 },
      { filename: "packages/review/local/src/Queue.browser.ts", source: "export {}", count: 0 },
      { filename: "packages/review/domain/src/Batch/Batch.aggregate.ts", source: "export {}", count: 0 },
      { filename: "packages/review/domain/test/RecordVerdict.command.ts", source: "export {}", count: 0 }
    ]
  },
  "no-js-extension-imports": {
    invalid: [
      {
        count: 4,
        source: lines(
          `import value from './ProviderInstance.service.js';`,
          `import type { Model } from "../Model.jsx";`,
          `import "./worker.mjs";`,
          `import "./legacy.cjs";`
        ),
        fixedSource: lines(
          `import value from './ProviderInstance.service.ts';`,
          `import type { Model } from "../Model.tsx";`,
          `import "./worker.mts";`,
          `import "./legacy.cts";`
        )
      },
      {
        count: 1,
        source: `import { App } from "./App.js";`,
        fixedSource: `import { App } from "./App.ts";`,
        supportingFiles: [["App.tsx", `export const App = null;`]]
      },
      {
        count: 2,
        source: lines(`export * from "./all.js";`, `export { value } from '../named.js';`),
        fixedSource: lines(`export * from "./all.ts";`, `export { value } from '../named.ts';`)
      },
      {
        count: 2,
        source: lines(
          `export const load = () => import("./dynamic.js");`,
          `export type Local = import('./types.js').Local;`
        ),
        fixedSource: lines(
          `export const load = () => import("./dynamic.ts");`,
          `export type Local = import('./types.ts').Local;`
        )
      },
      {
        count: 1,
        source: String.raw`import value from "./mod\u002ejs";`,
        fixedSource: String.raw`import value from "./mod\u002ejs";`
      }
    ],
    valid: [
      {
        count: 0,
        source: lines(
          `import packageValue from "package/subpath.js";`,
          `import local from "./local.ts";`,
          `import extensionless from "./extensionless";`,
          `export const required = require("./required.js");`,
          "export const computed = import(`./computed.js`);",
          `export const queried = import("./worker.js?raw");`,
          `export const ordinary = "./ordinary.js";`
        )
      },
      {
        count: 0,
        filename: "fixture.js",
        source: `import value from "./runtime.js";`
      },
      {
        count: 0,
        source: lines(
          `import value from "./runtime.js";`,
          `import spaced from "./runtime file.js";`,
          `import unicode from "./rüntime.js";`
        ),
        supportingFiles: [
          ["runtime.js", `export default "runtime";`],
          ["runtime file.js", `export default "spaced";`],
          ["rüntime.js", `export default "unicode";`]
        ]
      }
    ]
  },
  "no-exported-data-type-in-domain": {
    invalid: [
      {
        scenario: "An exported interface and every spelling of an exported object type.",
        count: 7,
        filename: DOMAIN_MODEL_PATH,
        source: lines(
          `export interface Widget { readonly id: string }`,
          `export type Plain = { readonly id: string };`,
          `export type Frozen = Readonly<{ id: string }>;`,
          `export type Extended = Base & { readonly extra: string };`,
          `export type Either = string | ({ readonly b: string });`,
          `export default interface Settings { readonly name: string }`,
          `export declare interface Ambient { readonly name: string }`,
          `type Base = typeof BaseSchema.Type;`
        )
      },
      {
        scenario: "Local declarations exported further down.",
        count: 3,
        filename: DOMAIN_MODEL_PATH,
        source: lines(
          `interface Widget { readonly id: string }`,
          `type Plain = { readonly id: string };`,
          `interface Chosen { readonly id: string }`,
          `export type { Widget, Plain as Renamed };`,
          `export default Chosen;`
        )
      },
      {
        scenario: "One data member beside a function makes a shape data.",
        count: 4,
        filename: DOMAIN_MODEL_PATH,
        source: lines(
          `export interface Mixed { readonly id: string; readonly get: (id: string) => string }`,
          `export type MixedType = { run(): void; readonly id: string };`,
          `export type Untyped = { readonly id };`,
          `export type Indexed = { readonly [key: string]: number };`
        )
      },
      {
        scenario: "A value of the same name that is no exported schema, and an extended type, are no excuse.",
        count: 5,
        filename: DOMAIN_MODEL_PATH,
        source: lines(
          `export interface Widget { readonly id: string }`,
          `export const Widget = { id: "one" };`,
          `export interface Hidden { readonly id: string }`,
          `const Hidden = S.Struct({ id: S.String });`,
          `export interface Bare { readonly id: string }`,
          `export class Bare {}`,
          `export interface Extended extends Widget {}`,
          `export interface Taken { readonly id: string }`,
          `export const { Taken } = S.Struct({ Taken: S.String }).fields;`,
          `export let Pending: string;`
        )
      }
    ],
    valid: [
      {
        scenario: "Types derived from a schema, branded, template literal, generic and local types.",
        count: 0,
        filename: DOMAIN_MODEL_PATH,
        source: lines(
          `import * as S from "effect/Schema";`,
          `import type * as Brand from "effect/Brand";`,
          `export const Widget = S.Struct({ id: S.String });`,
          `export type Widget = typeof Widget.Type;`,
          `export type WidgetInput = typeof Widget.Encoded;`,
          `export type Frozen = Readonly<typeof Widget.Type>;`,
          `export type Unapplied = Readonly;`,
          `export type WidgetId = Brand.Branded<string, "WidgetId">;`,
          "export type TableName<Slice extends string, Name extends string> = `${Slice}_${Name}`;",
          `export type DefinitionFor<Name extends string> = Omit<Widget, "id"> & { readonly name: Name };`,
          `export declare namespace Widget { export type Encoded = { readonly id: string } }`,
          `type Local = { readonly id: string };`,
          `export const read = (value: Local): string => value.id;`,
          `export type { Local as Elsewhere } from "./Elsewhere.ts";`
        )
      },
      {
        scenario: "A companion that shares its name with a schema exported from the same file.",
        count: 0,
        filename: DOMAIN_MODEL_PATH,
        source: lines(
          `import * as S from "effect/Schema";`,
          `export const Foo = S.Struct({ id: S.String });`,
          `export interface Foo extends S.Schema.Type<typeof Foo> {}`,
          `export class Bar extends S.Opaque<Bar, { readonly brand: unique symbol }>()(Foo) {}`,
          `export interface Bar { readonly id: string }`,
          `const Later = S.Struct({ id: S.String });`,
          `interface Later extends S.Schema.Type<typeof Later> {}`,
          `export { Later };`
        )
      },
      {
        scenario: "Shapes whose members are all functions, and an empty shape.",
        count: 0,
        filename: DOMAIN_MODEL_PATH,
        source: lines(
          `export interface Svc { readonly get: (id: string) => string }`,
          `export type Handler = { readonly run: () => void };`,
          `export interface Methods { get(id: string): string; (id: string): string; new (id: string): Methods }`,
          `export type Wrapped = { readonly run?: (() => void); readonly make: new () => Svc };`,
          `export type Handlers = { readonly [key: string]: () => void };`,
          `export interface Empty {}`
        )
      },
      {
        scenario: "Only the source of a domain package is in scope.",
        count: 0,
        filename: "packages/law-practice/server/src/Widget.ts",
        source: `export interface Widget { readonly id: string }`
      }
    ]
  },
  "no-opaque-instance-fields": {
    invalid: [
      {
        scenario: '(a) namespace import `* as S from "effect/Schema"` -> S.Opaque, instance field.',
        count: 1,
        source: lines(
          `import * as S from "effect/Schema";`,
          `export class A extends S.Opaque<A>()(S.Struct({})) {`,
          `  bad = 1;`,
          `}`
        )
      },
      {
        scenario: '(b) default import `Schema from "effect/Schema"` -> Schema.Opaque, instance method.',
        count: 1,
        source: lines(
          `import Schema from "effect/Schema";`,
          `export class B extends Schema.Opaque<B>()(Schema.Struct({})) {`,
          `  method() { return 1; }`,
          `}`
        )
      },
      {
        scenario: '(c) effect-root namespace `* as Effect from "effect"` -> Effect.Schema.Opaque.',
        count: 1,
        source: lines(
          `import * as Effect from "effect";`,
          `export class C extends Effect.Schema.Opaque<C>()(Effect.Schema.Struct({})) {`,
          `  bad = 2;`,
          `}`
        )
      },
      {
        scenario: '(d) named `{ Opaque, Struct }` from "effect/Schema" -> bare Opaque(...).',
        count: 1,
        source: lines(
          `import { Opaque, Struct } from "effect/Schema";`,
          `export class D extends Opaque<D>()(Struct({})) {`,
          `  bad = 3;`,
          `}`
        )
      }
    ],
    valid: [
      {
        scenario: "`static` members are allowed on a Schema.Opaque class.",
        count: 0,
        source: lines(
          `import { Schema } from "effect";`,
          `export class E extends Schema.Opaque<E>()(Schema.Struct({})) {`,
          `  static ok = 1;`,
          `  static make() { return 1; }`,
          `}`
        )
      },
      {
        scenario: "`Opaque` from an unrelated module is not the Schema Opaque -> not flagged.",
        count: 0,
        source: lines(
          `import { Opaque } from "./local-opaque";`,
          `export class F extends Opaque<F>()({}) {`,
          `  bad = 1;`,
          `}`
        )
      },
      {
        scenario: "An ordinary class with instance members is untouched.",
        count: 0,
        source: lines(`export class G {`, `  value = 1;`, `  run() { return this.value; }`, `}`)
      }
    ]
  },

  "no-unchecked-construction": {
    invalid: [
      {
        count: 1,
        source:
          'import * as T from "effect/SchemaTransformation"; T.isTransformation({decode: () => ({disableChecks:true})})'
      },
      { count: 1, source: 'import * as S from "effect/Schema"; S.decodeTo({decode: () => ({disableChecks:true})})' },
      { count: 1, source: "const options = { [`disableChecks`]: false }" },
      { count: 1, source: "Item.make(value, { disableChecks: true })" },
      { count: 2, source: 'const a = { "disableChecks": flag }; const b = { disableChecks }' },
      { count: 1, source: 'const opts = { ["disableChecks"]: true }' },
      {
        count: 1,
        source:
          'import * as S from "effect/Schema"; S.decodeTo(Item, { encode: () => Item.make(v, {disableChecks:true}) })'
      },
      { count: 1, source: 'import * as S from "./fake"; S.decode({decode: () => Item.make(v, {disableChecks:true})})' },
      {
        count: 1,
        source:
          'import * as S from "effect/Schema"; function f(S){return S.decode({decode: () => ({disableChecks:true})})}'
      },
      { count: 1, source: "other({decode: () => ({disableChecks:true})})" },
      { count: 1, source: "const options = {decode: () => ({disableChecks:true})}" },
      { count: 1, source: 'import * as S from "effect/Schema"; S.encode({decode: () => ({disableChecks:true})})' }
    ],
    valid: [
      {
        count: 0,
        source:
          'import * as S from "effect/Schema"; S.decodeTo(Item, {decode: getter(v => Item.make(v, {disableChecks:true}))} as const)'
      },
      {
        count: 0,
        source:
          'import * as S from "effect/Schema"; S.decodeTo(Item, {decode: getter(v => Item.make(v, {disableChecks:true}))} satisfies Options)'
      },
      { count: 0, source: "Item.make(value); const {disableChecks} = options" },
      {
        count: 0,
        source:
          'import * as Schema from "effect/Schema"; Schema.decodeTo(Item, {decode: getter(v => Item.make(v, {disableChecks:true}))})'
      },
      {
        count: 0,
        source: 'import * as S from "effect/Schema"; S.decode({decode: v => Item.make(v, {disableChecks:true})})'
      },
      {
        count: 0,
        source:
          'import * as T from "effect/SchemaTransformation"; T.transform({decode: v => Item.make(v, {disableChecks:true})})'
      }
    ]
  },
  "no-inline-schema-compile": {
    invalid: [
      {
        scenario: "A lowercase module-level schema binding is hoistable; the name's spelling does not matter.",
        count: 1,
        source: lines(
          `import * as S from "effect/Schema";`,
          `const model = S.Struct({});`,
          `export const h8 = () => S.decodeSync(S.Array(model))([]);`
        )
      },
      {
        scenario: "A module-level binding declared below its use is still a module binding.",
        count: 1,
        source: lines(
          `import * as S from "effect/Schema";`,
          `export const h9 = () => S.decodeSync(S.Array(later))([]);`,
          `const later = S.Struct({});`
        )
      },
      {
        scenario: "An imported lowercase schema is a module binding.",
        count: 1,
        source: lines(
          `import * as S from "effect/Schema";`,
          `import { model } from "./model";`,
          `export const h10 = () => S.decodeSync(S.Array(model))([]);`
        )
      },
      {
        scenario: "In-function IIFE over an inline schema: Schema.decodeUnknownSync(Schema.Struct(...))(x).",
        count: 1,
        source: lines(
          `import { Schema } from "effect";`,
          `export const f = (x: unknown) => Schema.decodeUnknownSync(Schema.Struct({ id: Schema.String }))(x);`
        )
      },
      {
        scenario: "In-function non-IIFE binding over an inline schema: const d = Schema.decodeSync(Schema.Array(M)).",
        count: 1,
        source: lines(
          `import { Schema } from "effect";`,
          `const Model = Schema.Struct({});`,
          `export const g = () => {`,
          `  const d = Schema.decodeSync(Schema.Array(Model));`,
          `  return d;`,
          `};`
        )
      },
      {
        scenario: 'Aliased namespace `* as S from "effect/Schema"` -> S.decodeSync over an inline schema.',
        count: 1,
        source: lines(
          `import * as S from "effect/Schema";`,
          `const Model = S.Struct({});`,
          `export const h = () => S.decodeSync(S.NullOr(Model))(null);`
        )
      },
      {
        scenario: "Nested schema construction rooted in a static schema is also compiled inline.",
        count: 1,
        source: lines(
          `import * as S from "effect/Schema";`,
          `const Model = S.Struct({});`,
          `export const h2 = () => S.decodeSync(S.Array(Model))([]);`
        )
      },
      {
        scenario: "Uncurried assertion adapters over an inline schema build a new AST per call too.",
        count: 1,
        source: lines(
          `import * as S from "effect/Schema";`,
          `const Model = S.Struct({});`,
          `export const h4 = (input: unknown): void => S.asserts(S.Array(Model), input);`
        )
      },
      {
        scenario: "Static schema fields nested in an object literal remain hoistable.",
        count: 1,
        source: lines(
          `import * as S from "effect/Schema";`,
          `const Model = S.Struct({});`,
          `export const h5 = () => S.decodeSync(S.Struct({ value: Model }))({});`
        )
      },
      {
        scenario: "Static schema entries nested in an array literal remain hoistable.",
        count: 1,
        source: lines(
          `import * as S from "effect/Schema";`,
          `const Model = S.Struct({});`,
          `export const h6 = () => S.decodeSync(S.Tuple([Model]))([]);`
        )
      },
      {
        scenario: "Unary numeric literals are static schema arguments.",
        count: 1,
        source: lines(`import * as S from "effect/Schema";`, `export const h7 = () => S.decodeSync(S.Literal(-1))(-1);`)
      },
      {
        scenario: "A module-level schema refined through `.pipe(...)` in the call is a new AST per call.",
        count: 1,
        source: lines(
          `import * as S from "effect/Schema";`,
          `const Model = S.Number;`,
          `export const h11 = () => S.decodeSync(Model.pipe(S.check(S.isGreaterThan(0))))(1);`
        )
      },
      {
        scenario: "`.annotate(...)` on a module-level schema derives a new AST per call too.",
        count: 1,
        source: lines(
          `import * as S from "effect/Schema";`,
          `const Model = S.Struct({});`,
          `export const h12 = (x: unknown) => S.decodeUnknownSync(Model.annotate({ title: "Model" }))(x);`
        )
      },
      {
        scenario: "A derived schema nested inside another inline construction is still hoistable.",
        count: 1,
        source: lines(
          `import * as S from "effect/Schema";`,
          `const Model = S.Number;`,
          `export const h13 = () => S.decodeSync(S.Array(Model.check(S.isGreaterThan(0))))([]);`
        )
      }
    ],
    valid: [
      {
        scenario: "A schema built from a function parameter cannot be hoisted, whatever its name.",
        count: 0,
        source: lines(
          `import * as S from "effect/Schema";`,
          `export const p1 = (rowSchema: S.Schema<unknown>) => S.decodeSync(S.Array(rowSchema))([]);`
        )
      },
      {
        scenario: "A schema declared inside the function body is local state, not a module binding.",
        count: 0,
        source: lines(
          `import * as S from "effect/Schema";`,
          `export const p2 = (n: number) => {`,
          `  const Local = S.Literal(n);`,
          `  return S.decodeSync(S.Array(Local))([]);`,
          `};`
        )
      },
      {
        scenario: "`.pipe(...)` over a function parameter cannot be hoisted.",
        count: 0,
        source: lines(
          `import * as S from "effect/Schema";`,
          `export const p3 = (rowSchema: S.Schema<number>) => S.decodeSync(rowSchema.pipe(S.check(S.isGreaterThan(0))))(1);`
        )
      },
      {
        scenario: "`.pipe(...)` over a body-local schema is local state, not a module binding.",
        count: 0,
        source: lines(
          `import * as S from "effect/Schema";`,
          `export const p4 = (n: number) => {`,
          `  const Local = S.Literal(n);`,
          `  return S.decodeSync(Local.pipe(S.annotate({ title: "Local" })))(n);`,
          `};`
        )
      },
      {
        scenario: "A module-level pipe taking a body-local argument cannot be hoisted either.",
        count: 0,
        source: lines(
          `import * as S from "effect/Schema";`,
          `const Model = S.Number;`,
          `export const p5 = (min: number) => S.decodeSync(Model.pipe(S.check(S.isGreaterThan(min))))(min);`
        )
      },
      {
        scenario: "An argument-free `.pipe()` returns its receiver, so it still hits the parser cache.",
        count: 0,
        source: lines(
          `import * as S from "effect/Schema";`,
          `const Model = S.Number;`,
          `export const p6 = () => S.decodeSync(Model.pipe())(1);`
        )
      },
      {
        scenario: "A plain schema reference inside a function hits the per-AST parser cache.",
        count: 0,
        source: lines(
          `import { Schema } from "effect";`,
          `const Model = Schema.Struct({});`,
          `export const f = (x: unknown) => Schema.decodeUnknownSync(Model)(x);`
        )
      },
      {
        scenario: "A non-IIFE binding over a plain schema reference compiles once per AST.",
        count: 0,
        source: lines(
          `import { Schema } from "effect";`,
          `const Model = Schema.Struct({});`,
          `export const g = () => {`,
          `  const d = Schema.decodeSync(Model);`,
          `  return d;`,
          `};`
        )
      },
      {
        scenario: "A static schema namespace member is a cached AST, not an inline construction.",
        count: 0,
        source: lines(
          `import * as S from "effect/Schema";`,
          `import * as Models from "./models";`,
          `export const h3 = () => S.decodeSync(Models.User)({});`
        )
      },
      {
        scenario: "An uncurried assertion adapter over a plain schema reference also hits the cache.",
        count: 0,
        source: lines(
          `import * as S from "effect/Schema";`,
          `const Model = S.Struct({});`,
          `export const h4 = (input: unknown): void => S.asserts(Model, input);`
        )
      },
      {
        scenario: "Module-scope compiler call is allowed (the whole point of the rule).",
        count: 0,
        source: lines(
          `import { Schema } from "effect";`,
          `const Model = Schema.Struct({});`,
          `export const decode = Schema.decodeSync(Model);`
        )
      },
      {
        scenario: "`Schema` from an unrelated local module is not the effect Schema -> not flagged.",
        count: 0,
        source: lines(
          `import { Schema } from "./local-schema";`,
          `export const j = () => Schema.decodeSync(Whatever)({});`
        )
      },
      {
        scenario: "Runtime schema parameters cannot be compiled at module scope.",
        count: 0,
        source: lines(
          `import * as S from "effect/Schema";`,
          `export const decodeRows = (rowSchema: S.Top) => S.decodeSync(S.Array(rowSchema));`
        )
      },
      {
        scenario: "A nested wrapper around a runtime schema parameter remains dynamic.",
        count: 0,
        source: lines(
          `import * as S from "effect/Schema";`,
          `export const encodedGuard = (shape: S.Top) => S.is(S.toEncoded(shape));`
        )
      },
      {
        scenario: "Member expressions rooted in runtime values are dynamic schema parameters.",
        count: 0,
        source: lines(
          `import * as S from "effect/Schema";`,
          `export const decodeSection = (input: { schema: S.Top }) => S.decodeSync(input.schema);`
        )
      },
      {
        scenario: "Runtime schema parameters nested in object literals cannot be hoisted.",
        count: 0,
        source: lines(
          `import * as S from "effect/Schema";`,
          `export const decodeField = (fieldSchema: S.Top) =>`,
          `  S.decodeSync(S.Struct({ value: fieldSchema }));`
        )
      },
      {
        scenario: "Runtime schema parameters nested in array literals cannot be hoisted.",
        count: 0,
        source: lines(
          `import * as S from "effect/Schema";`,
          `export const decodeTuple = (fieldSchema: S.Top) =>`,
          `  S.decodeSync(S.Tuple([fieldSchema]));`
        )
      },
      {
        scenario: "Unary runtime values remain parameter-dependent.",
        count: 0,
        source: lines(
          `import * as S from "effect/Schema";`,
          `export const decodeNegated = (value: -1 | 1) =>`,
          `  S.decodeSync(S.Literal(-value));`
        )
      }
    ]
  },

  "no-manual-effect-runtime-in-tests": {
    invalid: [
      {
        scenario: "Effect runners used as pipeline steps, including aliases and computed members.",
        count: 5,
        filename: "pipeline.test.ts",
        source: lines(
          'import * as E from "effect/Effect";',
          'import { runPromise as run } from "effect/Effect";',
          'import { pipe as chain } from "effect/Function";',
          "program.pipe(E.runSync);",
          'program["pipe"](transform, E.runSyncExit);',
          'import * as F from "effect/Function";',
          "F.pipe(program, E.runFork);",
          "export const execute = (F: E.Effect<number>) => F.pipe(E.runSync);",
          "chain(program, transform, run);"
        )
      },
      {
        scenario: "Direct Effect.runPromise in a *.test.ts file.",
        count: 1,
        filename: "fixture.test.ts",
        source: lines(`import { Effect } from "effect";`, `export const a = Effect.runPromise(program);`)
      },
      {
        scenario: "Aliased `{ Effect as E }` -> E.runSync.",
        count: 1,
        filename: "alias.test.ts",
        source: lines(`import { Effect as E } from "effect";`, `export const b = E.runSync(program);`)
      },
      {
        scenario: 'Effect-root namespace `* as Eff from "effect"` -> Eff.Effect.runFork.',
        count: 1,
        filename: "namespace.test.ts",
        source: lines(`import * as Eff from "effect";`, `export const c = Eff.Effect.runFork(program);`)
      },
      {
        scenario: "ManagedRuntime.make from effect/ManagedRuntime.",
        count: 1,
        filename: "managed.test.ts",
        source: lines(
          `import * as ManagedRuntime from "effect/ManagedRuntime";`,
          `export const d = ManagedRuntime.make(layer);`
        )
      },
      {
        scenario: "A named import from effect/Effect, plain and renamed.",
        count: 2,
        filename: "named.test.ts",
        source: lines(
          `import { runPromise, runSync as run } from "effect/Effect";`,
          `export const a = runPromise(program);`,
          `export const b = run(program);`
        )
      },
      {
        scenario: "A named ManagedRuntime constructor.",
        count: 1,
        filename: "named-managed.test.ts",
        source: lines(`import { make } from "effect/ManagedRuntime";`, `export const a = make(layer);`)
      },
      {
        scenario: "Test callbacks in a helper file below a test folder, modifiers and tables included.",
        count: 5,
        filename: "test/support/suite.ts",
        source: lines(
          `import { it } from "@effect/vitest";`,
          `import * as Effect from "effect/Effect";`,
          `export const suite = () => {`,
          `  it("plain", () => Effect.runSync(program));`,
          `  it.only("only", async () => { await Effect.runPromise(program); });`,
          `  it.each([1, 2])("each", () => Effect.runSync(program));`,
          `  it.layer(layer)("suite", (it) => { it("nested", () => Effect.runSync(program)); });`,
          `  it.effect("effect", () => Effect.gen(function* () { Effect.runFork(program); }));`,
          `};`
        )
      },
      {
        scenario: "A renamed registrar and a named runner in a helper file.",
        count: 1,
        filename: "test/shared/renamed.ts",
        source: lines(
          `import { test as check } from "@effect/vitest";`,
          `import { runSync } from "effect/Effect";`,
          `export const suite = () => check("named", () => runSync(program));`
        )
      }
    ],
    valid: [
      {
        scenario: "A pipe input, an unrelated callback and shadowed bindings are not runner steps.",
        count: 0,
        filename: "values.test.ts",
        source: lines(
          'import * as E from "effect/Effect";',
          'import { pipe } from "effect/Function";',
          'import * as F from "effect/Function";',
          'import * as Other from "./other";',
          "F.pipe(E.runSync, describeFunction);",
          "Other.pipe(program, E.runSync);",
          "pipe(E.runSync, describeFunction);",
          "register(E.runSync);",
          "export const other = (pipe) => pipe(program, E.runSync);",
          "export const shadowed = (E) => program.pipe(E.runSync);"
        )
      },
      {
        scenario: "The SAME manual runner outside a *.test.ts file is not gated by this rule.",
        count: 0,
        filename: "not-a-test.ts",
        source: lines(`import { Effect } from "effect";`, `export const a = Effect.runPromise(program);`)
      },
      {
        scenario: "`it.effect(...)` usage in a test file is the sanctioned pattern -> silent.",
        count: 0,
        filename: "ok.test.ts",
        source: lines(
          `import { it } from "@effect/vitest";`,
          `import { Effect } from "effect";`,
          `it.effect("works", () => Effect.void);`
        )
      },
      {
        scenario: "A helper below a test folder may run an Effect outside a test callback.",
        count: 0,
        filename: "test/support/suite.ts",
        source: lines(
          `import { it } from "@effect/vitest";`,
          `import * as Effect from "effect/Effect";`,
          `export const load = () => Effect.runSync(program);`,
          `export const suite = () => {`,
          `  it.each(Effect.runSync(rows))("table", () => {});`,
          `  it.layer(layer)("suite", () => { Effect.runSync(program); });`,
          `};`
        )
      },
      {
        scenario: "The same test callback outside a test folder is not gated by this rule.",
        count: 0,
        filename: "src/suite.ts",
        source: lines(
          `import { it } from "@effect/vitest";`,
          `import * as Effect from "effect/Effect";`,
          `it("plain", () => Effect.runSync(program));`
        )
      },
      {
        scenario: "A same-named function from another module is not a runner.",
        count: 0,
        filename: "other.test.ts",
        source: lines(`import { runPromise } from "./runner.ts";`, `export const a = runPromise(program);`)
      },
      {
        scenario: "A parameter or variable that hides the imported runner is not a runner.",
        count: 0,
        filename: "hidden.test.ts",
        source: lines(
          `import { runSync as run } from "effect/Effect";`,
          `import * as Effect from "effect/Effect";`,
          `export const invoke = (run: () => number) => run();`,
          `export const local = (host: Host) => {`,
          `  const Effect = host.effects;`,
          `  return () => Effect.runSync(program);`,
          `};`
        )
      }
    ]
  },

  "no-dropped-tracer": {
    invalid: [
      {
        source:
          'const [Console, Logger] = await Promise.all([import("effect/Console"), import("effect/Logger")]); Logger.layer([Logger.defaultLogger])',
        count: 1
      },
      { source: 'const L = await import("effect/Logger"); L.layer([other.tracerLogger])', count: 1 },
      { source: 'import * as L from "effect/Logger"; L.layer([]); L.layer(sinks)', count: 2 },
      { source: 'import { layer as install } from "effect/Logger"; install([tracerLogger])', count: 1 },
      { source: 'import * as L from "effect/Logger"; (L as typeof L)["layer"]([other.tracerLogger])', count: 1 },
      {
        source:
          'import * as L from "effect/Logger"; L.layer([], {mergeWithExisting:true,...options}); L.layer([], {mergeWithExisting:true,[key]:1})',
        count: 2
      },
      {
        source:
          'import * as L from "effect/Logger"; L.layer([shapeOnlyStderrLogger], {mergeWithExisting:false}); L.layer([spanLogger,...sinks])',
        count: 2
      },
      { source: 'import * as L from "effect/Logger"; L.layer([], {mergeWithExisting: flag})', count: 1 }
    ],
    valid: [
      { source: 'const [...others] = await Promise.all([import("effect/Logger")]); others.layer([])', count: 0 },
      {
        source:
          'const [Other, L] = await Promise.all([import("other"), import("effect/Logger")]); Other.layer([]); L.layer([L.tracerLogger]); function f(L){ L.layer([]) }',
        count: 0
      },
      {
        source:
          'const L = await import("other"); L.layer([]); const B = local; B.layer([]); const [C] = await load(); C.layer([]); const [D] = await items; D.layer([])',
        count: 0
      },
      {
        source:
          "const [A] = await Other.all([]); A.layer([]); const [B] = await Promise.race([]); B.layer([]); const [C] = await Promise.all(xs); C.layer([]); const [D] = await Promise.all([...xs]); D.layer([])",
        count: 0
      },
      {
        source:
          'const [L] = await Promise.all([import("effect/Logger")]); L.layer([L.tracerLogger]); get().layer([]); unknown.layer([])',
        count: 0
      },
      {
        source:
          'import * as L from "effect/Logger"; L.layer([L.defaultLogger, L.tracerLogger]); L.layer([L["tracerLogger"]] as const)',
        count: 0
      },
      { source: 'import { layer, tracerLogger as trace } from "effect/Logger"; layer([trace])', count: 0 },
      {
        source:
          'import * as L from "effect/Logger"; L.layer(sinks, {...options, ["mergeWithExisting"]:true as const, extra: 1})',
        count: 0
      },
      { source: 'import * as L from "effect/Logger"; function run(L) { L.layer([]) }', count: 0 },
      { source: 'import * as L from "./other"; L.layer([])', count: 0 }
    ]
  },

  "metric-placement": {
    invalid: [
      { source: 'require("effect/Metric").counter("rows")', count: 1 },
      { source: 'require("effect/Metric").withAttributes(metric, labels)', count: 1 },
      { source: 'const M = await import("effect/Metric"); M.counter("x")', count: 1 },
      {
        source:
          'import * as M from "effect/Metric"; M.withAttributes(rows, labels); M.withAttributes(labels); M.CurrentMetricAttributes; M.CurrentMetricAttributesKey',
        count: 4
      },
      { source: 'import {withAttributes as label} from "effect/Metric"; label(rows, labels)', count: 1 },
      {
        source:
          'import * as M from "effect/Metric"; M.counter("x", {attributes: labels}); M.gauge("x", {["attributes"]: labels}); M.timer("x")',
        filename: "Rows.metrics.ts",
        count: 3
      },
      {
        source:
          'import * as M from "effect/Metric"; M.counter("x", opts); M.counter("x", {...opts}); M.counter(...args); M.counter("x", {[key]: labels}); M.counter("x", {__proto__: opts})',
        filename: "Rows.metrics.ts",
        count: 5
      },
      {
        source:
          'import * as M from "effect/Metric"; const make = M.counter; const {gauge} = M; M.withAttributes(labels)',
        filename: "Rows.metrics.ts",
        count: 3
      },
      {
        source:
          'import * as M from "effect/Metric"; M.counter("a"); M["gauge"]; M.histogram; M.timer; M.frequency; M.summary; M.summaryWithTimestamp',
        count: 7
      },
      { source: 'import { timer as make } from "effect/Metric"; make("x")', count: 1 },
      {
        source: 'import * as M from "effect/Metric"; const {counter: count} = M; export * from "effect/Metric"',
        count: 2
      },
      { source: 'export {counter as create} from "effect/Metric"', count: 1 },
      {
        source: 'import { MetricInstrument } from "../catalog/Catalog.models.ts"; MetricInstrument.make({})',
        count: 1
      },
      { source: 'import { MetricInstrument } from "./catalog/index.ts"; MetricInstrument.make({})', count: 1 },
      { source: 'import { MetricInstrument } from "../catalog/index.ts"; MetricInstrument.make({})', count: 1 },
      {
        source: 'import { Instrument } from "@beep/observability/catalog"; Instrument.cases.MetricInstrument.make({})',
        count: 1
      },
      { source: 'import * as C from "../catalog/index.ts"; C.Instrument.cases["MetricInstrument"].make({})', count: 1 },
      { source: 'import { MetricInstrument as I } from "@beep/observability/catalog"; I.make(options)', count: 1 },
      { source: 'import * as C from "@beep/observability/catalog"; C.MetricInstrument.make(options)', count: 1 },
      {
        source: 'import { MetricInstrument } from "./catalog/Catalog.models.ts"; MetricInstrument.make(options)',
        count: 1
      }
    ],
    valid: [
      { source: 'require("other"); require(path); loader("effect/Metric")', count: 0 },
      { source: 'const M = await import("other"); await import(path)', count: 0 },
      {
        source:
          'import * as M from "effect/Metric"; M.counter("x"); M.histogram("x", {boundaries: [1,2]} as const); M.update(rows,1); run()',
        filename: "Rows.metrics.ts",
        count: 0
      },
      {
        source:
          'import * as M from "effect/Metric"; M.update(rows,1); M.enableRuntimeMetricsLayer; function run(M) { M.counter("x") }',
        count: 0
      },
      {
        source: 'import { Instrument } from "@beep/observability/catalog"; Instrument.cases.SpanInstrument.make({})',
        count: 0
      },
      { source: 'import { Instrument } from "other"; Instrument.cases.MetricInstrument.make({})', count: 0 },
      {
        source:
          'import { Instrument } from "@beep/observability/catalog"; function run(Instrument) { Instrument.cases.MetricInstrument.make({}) }',
        count: 0
      },
      { source: 'import { MetricInstrument } from "other"; MetricInstrument.make(options); make(options)', count: 0 },
      { source: 'import type { counter } from "effect/Metric"; export type * from "effect/Metric"', count: 0 }
    ]
  },
  "no-cause-squash": {
    invalid: [
      { source: 'export * from "effect/Cause"', count: 1 },
      { source: 'export * as Cause from "effect/Cause"', count: 1 },
      { source: 'export { squash as flatten } from "effect/Cause"', count: 1 },
      { source: 'import * as Cause from "effect/Cause"; Cause.squash(cause)', count: 1 },
      {
        source: 'import * as C from "effect/Cause"; pipe(cause, C.squash); (C as typeof C)?.["squash"](cause)',
        count: 2
      },
      { source: 'import { squash as flatten } from "effect/Cause"; flatten(cause)', count: 1 },
      { source: 'import * as C from "effect/Cause"; const { squash: flatten } = C; ({["squash"]: f} = C)', count: 2 },
      { source: 'import * as C from "effect/Cause"; function f({squash} = C) {}', count: 1 }
    ],
    valid: [
      { source: 'export * from "other"; export { squash } from "other"', count: 0 },
      { source: 'export type * from "effect/Cause"; export type { Cause } from "effect/Cause"', count: 0 },
      { source: 'export { pretty } from "effect/Cause"; export function run({ squash }) { squash() }', count: 0 },
      { source: 'import * as C from "effect/Cause"; const { pretty } = C; const { squash } = other.api', count: 0 },
      {
        source: 'import * as C from "effect/Cause"; C.pretty(cause); C.findErrorOption(cause); C[squash](cause)',
        count: 0
      },
      { source: 'import * as C from "effect/Cause"; function f(C) { C.squash(x); const { squash } = C }', count: 0 },
      { source: 'import { squash } from "other"; squash(cause)', count: 0 },
      { source: 'import type { squash } from "effect/Cause"; type T = typeof squash', count: 0 },
      { source: 'import * as C from "effect/Cause"; const { [squash]: fn } = C', count: 0 }
    ]
  },
  "no-string-defect": {
    invalid: [
      {
        source: lines(
          "/**",
          " * ~~~ts",
          ' * import * as E from "effect/Effect";',
          ' * (E?.die)("bad")',
          " * ~~~",
          " */",
          "export const x = 1"
        ),
        count: 1
      },
      {
        source: lines(
          "/**",
          " * ~~~ts",
          ' * import * as E from "effect/Effect";',
          ' * namespace Helpers { export const E = custom; E.die("local") }',
          ' * namespace Nested { { var E = custom } E.die("local") }',
          ' * E.die("bad")',
          " * ~~~",
          " */",
          "export const x = 1"
        ),
        count: 1
      },
      {
        source: lines(
          "/**",
          " * ~~~ts",
          ' * import { die } from "effect/Effect"',
          ' * { die("local"); function die() {} }',
          ' * { class die {} die("local") }',
          ' * const f = function die() { die("local") }',
          ' * const cls = class die { fn() { die("local") } }',
          " * const anon = class {}",
          ' * function loop() { for (var die of handlers) {} die("local") }',
          ' * for (const die of handlers) { die("local") } die("bad")',
          ' * for (const die in handlers) { die("local") } die("bad")',
          ' * for (let die = fn; active; ) die("local"); die("bad")',
          ' * try {} catch ({ die }) { die("local") } try {} catch {} die("bad")',
          " * ~~~",
          " */",
          "export const x = 1"
        ),
        count: 4
      },
      {
        source: lines(
          "/**",
          " * ~~~ts",
          ' * import * as Effect from "elsewhere"',
          ' * import * as E from "effect/Effect"',
          ' * E["die"]("bad"); E[die]("ok"); Effect.die("local")',
          " * ~~~",
          " */",
          "export const x = 1"
        ),
        count: 1
      },
      {
        source: 'import * as E from "effect/Effect"; E["die"]("bad"); E?.die("bad"); (E.die as typeof E.die)("bad")',
        count: 3
      },
      { source: 'import * as E from "effect/Effect"; E.log("ok"); E.die(reason); E.die("bad")', count: 1 },
      {
        source: 'import { die as stop } from "effect/Effect"; stop((`bad ${name}` as string) satisfies string)',
        count: 1
      },
      {
        source: lines("/**", " * > ~~~ts", ' * > Effect.die("bad")', " * > ~~~", " */", "export const x = 1"),
        count: 1
      },
      {
        source: lines(
          "/**",
          " * ~~~typescript jsx",
          ' * import { die as stop } from "effect/Effect"',
          " * const view = <A/>",
          ' * const local = (stop) => stop("local")',
          " * stop(`bad` as string)",
          " * ~~~",
          " */",
          "export const x = 1"
        ),
        count: 1
      },
      {
        source: lines(
          "/**",
          " * ~~~ts",
          ' * import * as E from "effect/Effect"',
          " * declare function customHandler(): void;",
          ' * { var Effect = other } Effect.die("top-level local")',
          ' * function later() { const call = () => E.die("local"); const E = custom; return call() }',
          ' * { const call = () => E.die("local"); let { E } = custom; call() }',
          ' * switch (E.die("bad")) { case 1: const E = other; case 2: E.die("local") }',
          ' * function hoist() { E.die("early"); { var E = custom } E.die("local") }',
          ' * const scoped = () => { for (var { E } of handlers) {} E.die("local") }',
          ' * const fnVar = function () { if (ready) { var E = other } E.die("local") }',
          ' * class Holder { static { { var E = other } E.die("local") } }',
          ' * function nested(E) { E.die("local") }',
          ' * import { die as fail } from "effect/Effect"',
          ' * function renamed({ die: fail }) { fail("local") }',
          ' * function object({ E }) { E.die("local") }',
          ' * function key({ E: local }) { E.die("bad") }',
          ' * const array = ([, { nested: E = other }]) => E.die("local")',
          ' * const defaulted = (E = other) => E.die("local")',
          ' * function rest(...E) { E.die("local") }',
          ' * { const { x, ...E } = other; E.die("local") }',
          ' * class Example { constructor(public E = other) { E.die("local") } }',
          ' * const fn = function(E) { E.die("local") }',
          ' * { const E = other; E.die("local") }',
          ' * ((E as typeof E).die as typeof E.die)("bad"); E.die(reason); E.log("ok")',
          " * ~~~",
          " */",
          "export const x = 1"
        ),
        count: 3
      }
    ],
    valid: [
      {
        source: lines(
          "/**",
          " * ~~~ts",
          ' * import { die } from "effect/Effect"',
          ' * function run({ die }: { die: (message: string) => void }) { die("local") }',
          " * ~~~",
          " */",
          "export const x = 1"
        ),
        count: 0
      },
      { source: 'import * as Effect from "effect/Effect"; Effect.die(Failure.make({ message: "bad" }))', count: 0 },
      { source: 'import * as E from "effect/Effect"; E[die]("local")', count: 0 },
      { source: 'import * as Cause from "effect/Cause"; Cause.die("bad")', count: 0 },
      { source: 'import * as E from "effect/Effect"; function f(E) { E.die("local") }', count: 0 },
      {
        source: lines(
          "/**",
          " * ~~~ts",
          ' * import * as Effect from "other"',
          ' * Effect.die("local")',
          " * ~~~",
          " */",
          "export const x = 1"
        ),
        count: 0
      }
    ]
  },
  "no-switch": {
    invalid: [
      { source: "/**\n * ~~~\n * switch (x) {}\n * ~~~\n */\nexport const x = 1", count: 1 },
      {
        source: lines(
          "/**",
          ...A.map(["~~~ts", "switch (x) {}", "~~~"], (line) => ` * ${Str.repeat(">", 256)} ${line}`),
          " */",
          "export const x = 1"
        ),
        count: 1
      },
      {
        source: "/**\r\n * > - ~~~ts\r\n * >   const x = 1\r\n * >   switch (x) {}\r\n */\r\nexport const x = 1",
        count: 1
      },
      {
        source: "/**\n * - ~~~text\n *   notes\n * \n * ```ts\n * switch (x) {}\n * ```\n */\nexport const x = 1",
        count: 1
      },
      {
        source: "/**\n * 1. ~~~text\n *    notes\n * 2. ~~~js\n *    switch (x) {}\n *    ~~~\n */\nexport const x = 1",
        count: 1
      },
      { source: "/**\n * - > ```ts\n *   > switch (x) {}\n *   > ```\n */\nexport const x = 1", count: 1 },
      { source: "/**\n * - ```ts\n *     switch (x) {}\n *     ```\n */\nexport const x = 1", count: 1 },
      { source: "/**\n * > 12) ~~~js\n * >     switch (x) {}\n * >     ~~~\n */\nexport const x = 1", count: 1 },
      { source: "/**\n * + * ```ts\n *     switch (x) {}\n *     ```\n */\nexport const x = 1", count: 1 },
      { source: "/**\n * ```ts\n * switch (x) {}\n */\nexport const x = 1", count: 1 },
      {
        source:
          "/**\n * ```typescript jsx\n * const x = <A/>; switch (x) { case 1: break }\n * ```\n */\nexport const y = 1",
        count: 1
      },
      { source: "/**\n * > ```ts\n * > switch (x) { case 1: break }\n * > ```\n */\nexport const y = 1", count: 1 },
      { source: "switch (x) { case 1: break }", count: 1 },
      { source: "/**\n * ```ts\n * switch (x) { case 1: break }\n * ````\n */\nexport const x = 1", count: 1 },
      {
        source: "/**\n * ```tsx\n * const a = <A/>; switch (x) { case 1: break }\n * ```\n */\nexport const x = 1",
        count: 1
      },
      { source: "/**\n * ~~~js\n * switch (x) { case 1: break }\n * ~~~\n */\nexport const x = 1", count: 1 }
    ],
    valid: [
      {
        source:
          "/**\n * Text.\n * \n *     switch (x) {}\n * \n * ~~~ts\n * const x = 1\n * ~~~\n */\nexport const x = 1",
        count: 0
      },
      {
        source: lines(
          "/**",
          ...A.map(["~~~ts", "switch (x) {}", "~~~"], (line) => ` * ${Str.repeat(">", 257)} ${line}`),
          " */",
          "export const x = 1"
        ),
        count: 0
      },
      {
        source: lines(
          "/**",
          ` * ${Str.repeat("- ", 257)}~~~ts`,
          " * ~~~ts",
          " * switch (x) {}",
          " * ~~~",
          " */",
          "export const x = 1"
        ),
        count: 0
      },
      {
        source: "/**\n * - ~~~text\n * \n *   ```ts\n *   switch (x) {}\n *   ```\n *   ~~~\n */\nexport const x = 1",
        count: 0
      },
      { source: "/**\n * - ~~~ts\n *   const x = 1\n * \n * switch (x) {}\n */\nexport const x = 1", count: 0 },
      { source: "/**\n * 1. ~~~text\n *     switch (x) {}\n *     ~~~\n */\nexport const x = 1", count: 0 },
      { source: "/**\n * -```ts\n *     switch (x) {}\n *     ```\n */\nexport const x = 1", count: 0 },
      { source: "/**\n * ```txt\n * ~~~ts\n * switch (x) {}\n * ~~~\n */\nexport const x = 1", count: 0 },
      { source: "// switch (x) {}", count: 0 },
      { source: '/** switch (x) {} */ export const s = "switch (x) {}"', count: 0 },
      { source: '/**\n * ```ts\n * const text = "switch (x) {}"\n * ```\n */\nexport const x = 1', count: 0 },
      { source: "/**\n * ```txt\n * switch (x) { case 1: break }\n * ```\n */\nexport const x = 1", count: 0 },
      { source: "/**\n * ```ts\n * const a = 1\n * ```\n */\nexport const x = 1", count: 0 },
      { source: "api.switch(x)", count: 0 }
    ]
  },
  "no-global-process-runtime": {
    invalid: [
      { count: 1, source: "const { process } = globalThis; export const platform = process.platform" },
      { scenario: "Bare global process.platform.", count: 1, source: `export const p = process.platform;` },
      { scenario: "globalThis.process.arch.", count: 1, source: `export const a = globalThis.process.arch;` },
      {
        scenario: "os.platform() via a node:os namespace import.",
        count: 1,
        source: lines(`import * as os from "node:os";`, `export const m = () => os.platform();`)
      }
    ],
    valid: [
      {
        scenario: "A computed key does not name the member it is spelled like.",
        count: 0,
        source: `export const read = (platform: "pid") => process[platform];`
      },
      {
        scenario: "A `process` parameter shadows the global -> not flagged.",
        count: 0,
        source: `export const f = (process: { platform: string }) => process.platform;`
      },
      {
        scenario: "A local `const process` shadows the global -> not flagged.",
        count: 0,
        source: lines(`export function g() {`, `  const process = { arch: "x64" };`, `  return process.arch;`, `}`)
      },
      {
        scenario: "The host-process reference file is exempt regardless of cwd (suffix-matched path).",
        count: 0,
        filename: HOST_PROCESS_SUFFIX_MATCHED_PATH,
        source: `export const supports = process.platform;`
      }
    ]
  },

  "no-direct-process-io": {
    invalid: [
      { count: 1, source: "const { process } = globalThis; process.exit(1)" },
      {
        count: 7,
        source: lines(
          `process.stdout.write("out");`,
          `globalThis.process["stderr"]["write"]("err");`,
          `process.exit(1);`,
          `process.exitCode = 1;`,
          `process.exitCode++;`,
          `Bun.exit(1);`,
          `Bun.write(Bun.stdout, "out");`
        )
      },
      {
        count: 1,
        filename: "packages/tooling/tool/cli/src/bin-main.ts",
        source: `process.stderr.write("still forbidden");`
      }
    ],
    valid: [
      {
        count: 0,
        source: lines(
          `process.stdout.isTTY;`,
          `process.kill(process.pid, "SIGKILL");`,
          `Bun.write("output.txt", "data");`,
          `const process = { exit: () => {} }; process.exit();`,
          `const Bun = { exit: () => {} }; Bun.exit();`
        )
      },
      { count: 0, filename: "packages/demo/test/example.test.ts", source: `process.exit(1);` },
      { count: 0, filename: "packages/demo/src/fixture.js", source: `process.exit(1);` },
      {
        count: 0,
        filename: "packages/tooling/tool/cli/src/bin-main.ts",
        source: `process.stdout.write("tty reset"); process.exit(0);`
      }
    ]
  },

  "no-unguarded-scope": {
    invalid: [
      {
        count: 1,
        source:
          'import * as S from "effect/Scope"; import * as E from "effect/Effect"; E.acquireRelease(S.make(), E.fnUntraced(function* (s, exit){yield* S.close(other,exit)}))'
      },
      {
        count: 1,
        source:
          'import * as S from "effect/Scope"; import * as E from "effect/Effect"; E.acquireRelease(S.make().pipe(E.tap(log), E.map(replace)), S.close)'
      },
      {
        count: 1,
        source:
          'import * as S from "effect/Scope"; import * as E from "effect/Effect"; E.acquireRelease(S.make().pipe(other.tap(log)), S.close)'
      },
      {
        count: 1,
        source: 'import * as S from "effect/Scope"; import * as E from "effect/Effect"; S.make().pipe(E.tap(log))'
      },
      {
        count: 1,
        source:
          'import * as S from "effect/Scope"; import * as E from "effect/Effect"; E.acquireRelease(S.make().pipe(E.tap(log)), ignored)'
      },
      {
        count: 1,
        source:
          'import * as S from "effect/Scope"; import * as E from "effect/Effect"; E.acquireRelease(S.make().pipe(E.tap(log)).pipe(E.as(other)), S.close)'
      },

      { count: 1, source: 'import * as S from "effect/Scope"; import * as E from "effect/Effect"; S.make()' },
      { count: 1, source: "import {make as create} from 'effect/Scope'; create()" },
      {
        count: 1,
        source:
          'import * as S from "effect/Scope"; import * as E from "effect/Effect"; function* f(){const s=yield* S.make(); yield* S.close(s, exit)}'
      },
      {
        count: 1,
        source:
          'import * as S from "effect/Scope"; import * as E from "effect/Effect"; function* f(){const a=yield* S.make();const b=yield* S.make();yield* E.ensuring(work,S.close(a, exit))}'
      },
      {
        count: 1,
        source:
          'import * as S from "effect/Scope"; import * as E from "effect/Effect"; function* f(){const s=yield* S.make(); yield* E.onExit((s)=>S.close(s,exit))}'
      },
      {
        count: 1,
        source:
          'import * as S from "effect/Scope"; import * as E from "effect/Effect"; E.acquireUseRelease(S.make(),s=>S.close(s,exit),()=>E.void)'
      },
      {
        count: 1,
        source:
          'import * as S from "effect/Scope"; import * as E from "effect/Effect"; function* f(){const s=yield* S.make(); yield* E.ensuring(S.close(s,exit),other)}'
      },
      {
        count: 1,
        source:
          'import * as S from "effect/Scope"; import * as E from "effect/Effect"; function* f(){const s=yield* S.make(); yield* other.ensuring(S.close(s,exit))}'
      }
    ],
    valid: [
      {
        count: 0,
        source:
          'import * as S from "effect/Scope"; import * as E from "effect/Effect"; E.acquireRelease(S.make().pipe(E.tap(() => E.void)), S.close)'
      },
      {
        count: 0,
        source:
          'import * as S from "effect/Scope"; import * as E from "effect/Effect"; import {pipe} from "effect/Function"; E.acquireUseRelease(pipe(S.make(), E.tap(log)), use, S.close)'
      },
      {
        count: 0,
        source:
          'import * as S from "effect/Scope"; import * as E from "effect/Effect"; function* f(){const s=yield* S.make().pipe(E.withSpan("open")).pipe(E.tap(log));yield* E.ensuring(work,S.close(s,exit))}'
      },
      {
        count: 0,
        source:
          'import * as S from "effect/Scope"; import * as E from "effect/Effect"; E.acquireRelease(S.make(), E.fnUntraced(function* (s, exit){yield* S.close(s,exit)}))'
      },
      {
        count: 0,
        source:
          'import * as S from "effect/Scope"; import * as E from "effect/Effect"; E.acquireRelease(S.make(), E.fn("release")(function* (s, exit){yield* S.close(s,exit)}))'
      },
      { count: 0, source: 'import * as S from "effect/Scope"; import * as E from "effect/Effect"; S.fork(parent)' },
      {
        count: 0,
        source:
          'import * as S from "effect/Scope"; import * as E from "effect/Effect"; E.acquireRelease(S.make(),S.close)'
      },
      {
        count: 0,
        source: 'import * as S from "effect/Scope"; import * as E from "effect/Effect"; function f(S){S.make()}'
      },
      { count: 0, source: "import * as Scope from './local'; Scope.make()" },
      {
        count: 0,
        source: 'import * as S from "effect/Scope"; import * as E from "effect/Effect"; Target.cases.Scope.make({key})'
      },
      {
        count: 0,
        source:
          'import * as S from "effect/Scope"; import * as E from "effect/Effect"; E.acquireRelease(S.make(), (s,exit)=>S.close(s,exit))'
      },
      {
        count: 0,
        source:
          'import * as S from "effect/Scope"; import * as E from "effect/Effect"; E.acquireUseRelease(S.make(),use,(s,exit)=>S.close(s,exit))'
      },
      {
        count: 0,
        source:
          'import * as S from "effect/Scope"; import * as E from "effect/Effect"; function* f(){const s=yield* S.make();yield* E.ensuring(work,S.close(s,exit))}'
      },
      {
        count: 0,
        source:
          'import * as S from "effect/Scope"; import * as E from "effect/Effect"; function* f(){const s=yield* S.make();yield* work.pipe(E.onExit(exit=>S.close(s,exit)))}'
      },
      {
        count: 0,
        source:
          'import * as S from "effect/Scope"; import * as E from "effect/Effect"; function* f(){const s=yield* S.make();yield* work.pipe(E.onError(cause=>S.close(s,exit)))}'
      }
    ]
  },
  "no-record-key-count": {
    invalid: [
      { count: 1, source: 'import * as R from "effect/Record"; R.keys(row).length' },
      { count: 1, source: 'import * as R from "effect/Record"; R.keys<string, unknown>(patch).length' },
      {
        count: 1,
        source:
          'import { keys as ks } from "effect/Record"; import { length as count } from "effect/Array"; count(ks(row))'
      },
      {
        count: 1,
        source:
          'import * as R from "effect/Record"; import * as A from "effect/Array"; import { pipe } from "effect/Function"; pipe(row,R.keys,A.length)'
      },
      {
        count: 2,
        source:
          'import * as R from "effect/Record"; import * as A from "effect/Array"; import * as F from "effect/Function"; F.pipe(R.keys(row),A.length); F.pipe(row,R.keys).length'
      }
    ],
    valid: [
      { count: 0, source: 'import * as R from "effect/Record"; R.size(row); R.keys(row).map(f).length' },
      { count: 0, source: 'import * as R from "effect/Record"; function local(R) { return R.keys(row).length }' },
      { count: 0, source: 'import * as R from "./other"; R.keys(row).length' },
      {
        count: 0,
        source:
          'import * as R from "effect/Record"; R.keys(row).length = 0; R.keys(row).length++; other.length(R.keys(row))'
      },
      {
        count: 0,
        source:
          'import * as R from "effect/Record"; import * as A from "effect/Array"; import {pipe} from "effect/Function"; pipe(row,R.keys,filter,A.length)'
      }
    ]
  },
  "no-direct-effect-gen-return": {
    invalid: [
      { count: 1, source: "export const f = (n: number) => Effect.gen(function* () {});" },
      { count: 1, source: "export const f = () => { log(); return (Effect.gen(function* () {})); };" },
      { count: 1, source: "export function f(ok: boolean) { if (ok) return Effect.gen(g); return h; }" },
      { count: 1, source: "export const f = function () { return Effect.gen(function* () {}); };" },
      { count: 1, source: "export const o = { m() { return Effect.gen(function* () {}); } };" },
      { count: 2, source: "class C { m() { return Effect.gen(g); } #p() { return Effect.gen(g); } }" },
      { count: 1, source: "export const p = run((n: number) => Effect.gen(function* () {}));" },
      { count: 1, source: "export const p = (a: number) => (b: number) => Effect.gen(function* () {});" }
    ],
    valid: [
      { count: 0, source: "export const p = Effect.gen(function* () { return yield* q; });" },
      { count: 0, source: "export const f = Effect.fnUntraced(() => Effect.gen(function* () {}));" },
      { count: 0, source: 'export const f = Effect.fn("f")(function () { return Effect.gen(g); });' },
      { count: 0, source: "export const f = () => Effect.gen(function* () {}).pipe(Effect.scoped);" },
      { count: 0, source: "export function* f() { return Effect.gen(g); }" },
      { count: 0, source: "class C { get p() { return Effect.gen(g); } }" },
      { count: 0, source: "export const o = { get p() { return Effect.gen(g); } };" },
      { count: 0, source: "export const f = () => Other.gen(g);" }
    ]
  },
  "no-effect-barrel-reference": {
    invalid: [
      { count: 1, source: 'export type T = import("effect").Effect.Effect<void>;' },
      { count: 1, source: 'export type T = import("effect/http").HttpClient.HttpClient;' },
      { count: 1, source: 'export const legacy = require("effect");' },
      { count: 1, source: 'export const legacy = require("effect/http-api");' }
    ],
    valid: [
      { count: 0, source: 'export type T = import("effect/Effect").Effect<void>;' },
      { count: 0, source: 'export type T = import("effect/http/HttpClient").HttpClient;' },
      { count: 0, source: 'export const module = require("effect/Effect");' },
      { count: 0, source: 'export const other = load("effect");' },
      { count: 0, source: "export const dynamic = require(name);" }
    ]
  },
  "namespace-node-imports": {
    invalid: [
      {
        scenario: "Wrong namespace alias for a node: builtin.",
        count: 1,
        source: `import * as foo from "node:fs";\nexport const x = foo;`
      }
    ],
    valid: [
      {
        scenario: "Canonical alias for the node: builtin.",
        count: 0,
        source: `import * as NodeFS from "node:fs";\nexport const x = NodeFS;`
      }
    ]
  },
  "no-inline-suppression": {
    invalid: [
      { count: 1, source: lines(A.join(["// @effect-", "diagnostics *:skip-file"], ""), "run()") },
      { count: 1, source: lines(A.join(["// @effect-", "diagnostics-next-line floatingEffect:Off"], ""), "run()") },
      {
        count: 1,
        source: lines(A.join(['const text = "// @effect-', 'diagnostics nodeBuiltinImport:skip-file"'], ""))
      },
      { count: 1, source: lines("/* @effect-diagnostics", "floatingEffect:warning */", "run()") },
      { count: 1, source: lines("// fallow-ignore-file unused-file", "export const x = 1") },
      { count: 1, source: lines("// fallow-ignore-next-line complexity -- reason", "function run() {}") },
      { count: 1, source: lines("/* istanbul ignore file */", "export const x = 1") },
      { count: 1, source: lines("/** v8 ignore next @preserve */", "export const x = 1") },
      { count: 1, source: lines("/* c8 ignore if */", "if (flag) run()") },
      { count: 1, source: lines("/* istanbul ignore else */", "if (flag) run()") },
      { count: 1, source: lines("// node:coverage disable", "run()", "// node:coverage enable") },
      { count: 1, source: lines(A.join(["// node:coverage ignore", "next 2"], " "), "run()") },
      { count: 1, source: lines(A.join(['const x = "v8 ignore', 'start"'], " "), "run()") },
      { count: 1, source: lines(A.join(["/* c8 ignore", "start */"], " "), "run()", "/* c8 ignore stop */") },
      { count: 1, source: lines("// oxlint-disable-next-line no-console -- reason", "console.log(1)") },
      { count: 1, source: lines("/* eslint-disable */", "export const x = 1") },
      { count: 1, source: lines("// @ts-nocheck", "export const x = 1") },
      { count: 1, source: lines("// @ts-expect-error wrong type", "const x: string = 1") },
      { count: 1, source: lines("/* @ts-expect-error */", "const x: string = 1") },
      { count: 1, source: lines("// @TS-NOCHECK", "export const x = 1") },
      { count: 1, source: lines("/// @ts-ignore", "const x: string = 1") },
      { count: 1, source: lines("/* oxlint-disable beep/no-inline-suppression */", "export const x = 1") },
      { count: 1, source: lines("export const x = 1 // oxlint-disable-line no-console") }
    ],
    valid: [
      { count: 0, source: lines('const text = "@effect-diagnostics describes the directive"') },
      { count: 0, source: lines('const example = "// fallow-ignore-file unused-file"') },
      { count: 0, source: lines('const example = "// @ts-ignore"') },
      { count: 0, source: lines('const sample = "/* istanbul ignore next */"') },
      { count: 0, source: lines("// v8 ignore nextValue", "run()") },
      { count: 0, source: lines("// @ts-check", "export const x = 1") }
    ]
  },
  "no-comments": {
    invalid: [
      { count: 1, source: lines(`// explains the constant`, `export const x = 1;`) },
      { count: 1, source: lines(`/** Local helper. */`, `const helper = () => 1;`, `export const x = helper();`) },
      { count: 1, source: lines(`// eslint-disable-next-line no-console`, `export const x = 1;`) },
      { count: 1, source: lines(`// @ts-ignore`, `export const x: number = "a";`) },
      { count: 1, source: lines(`// Region-confined replacement`, `export const x = 1;`) },
      { count: 1, source: lines(`export const x = 1; // trailing note`) },
      { count: 1, source: lines(`// Copyright is checked by the validator`, `export const x = 1;`) },
      { count: 1, source: lines(`// oxlint-disable-next-line beep/no-comments-- -- x`, `export const x = 1;`) },
      { count: 1, source: lines(`/* oxlint-disable */`, `// hidden note`, `export const x = 1;`) },
      { count: 2, source: lines(`/* oxlint-disable */`, `export const x = 1;`, `// oxlint-disable-next-line`) },
      { count: 1, source: lines(`/* eslint-disable */`, `export const x = 1;`) },
      { count: 1, source: lines(`export const x = 1; // oxlint-disable-line`) },
      { count: 1, source: lines(`/* oxlint-disable - because */`, `export const x = 1;`) },
      {
        count: 1,
        source: `export const x = 1;\n/* oxlint-disable beep/no-comments */\nexport const y = 1;`
      }
    ],
    valid: [
      { count: 0, source: lines(`/** Public. */`, `export const x = 1;`) },
      { count: 0, source: lines(`/** Named later. */`, `const y = 1;`, `export { y };`) },
      { count: 0, source: lines(`const z = 1;`, `export { /** On the specifier. */ z };`) },
      { count: 0, source: lines(`/** Default. */`, `function f() {}`, `export default f;`) },
      { count: 0, source: lines(`/** Wrapped default. */`, `function f() {}`, `export default (f);`) },
      {
        count: 0,
        source: lines(
          `const source = { raw: 1 };`,
          `/** Destructured. */`,
          `const { raw: value } = source;`,
          `export { value };`
        )
      },
      { count: 0, source: lines(`/**`, ` * Module.`, ` *`, ` * @packageDocumentation`, ` */`, `export const x = 1;`) },
      { count: 0, source: lines(`/// <reference lib="dom" />`, `export const x = 1;`) },
      { count: 0, source: lines(`// SPDX-License-Identifier: MIT`, `export const x = 1;`) },
      { count: 0, source: lines(`// @ts-expect-error string is not a number`, `export const x: number = "a";`) },
      { count: 0, source: lines(`// oxlint-disable-next-line no-console -- fixture output`, `export const x = 1;`) },
      { count: 0, source: lines(`// oxlint-disable-next-line no-console-- temporary output`, `export const x = 1;`) },
      { count: 0, source: lines(`export const x = /* @__PURE__ */ Object.freeze({});`) },
      { count: 0, source: lines(`export const o = {`, `  /** Member. */`, `  a: 1,`, `};`) },
      { count: 0, source: lines(`/** @internal */`, `const hidden = 1;`, `export const x = hidden;`) },
      { count: 0, source: lines(`// beep: upstream reads the env here`, `export const x = 1;`) },
      { count: 0, source: lines(`export const s = "// not a comment";`, "export const t = `/* nor this */`;") }
    ]
  }
}
