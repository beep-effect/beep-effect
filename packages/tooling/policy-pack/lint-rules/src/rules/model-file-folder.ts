import * as A from "effect/Array"
import * as O from "effect/Option"
import * as R from "effect/Record"
import * as Str from "effect/String"

import { defineRule } from "@oxlint/plugins"

import { toRepoPath } from "./utils.ts"

const owners: Readonly<Record<string, ReadonlyArray<string>>> = {
  id: ["contract", "domain", "kernel"],
  value: ["contract", "domain", "web", "review", "app", "library"],
  schema: ["contract", "domain", "kernel", "driver", "client", "infra", "ontology", "tool", "app", "library", "local"],
  read: ["contract"],
  payload: ["contract"],
  catalog: ["contract", "client", "kernel", "web", "review"],
  contract: ["contract", "app"],
  rejection: ["contract", "domain"],
  command: ["contract", "domain", "ontology", "tool", "driver"],
  event: ["domain"],
  state: ["domain", "web"],
  transition: ["domain"],
  union: ["domain"],
  sealed: ["domain"],
  rules: [
    "contract",
    "domain",
    "kernel",
    "driver",
    "client",
    "review",
    "infra",
    "ontology",
    "tool",
    "app",
    "library",
    "web"
  ],
  aggregate: ["domain"],
  decision: ["domain"],
  reference: ["domain"],
  context: ["domain", "kernel"],
  model: ["domain"],
  middleware: ["domain", "kernel"],
  api: ["domain"],
  view: ["domain"],
  query: ["domain"],
  stream: ["domain"],
  projection: ["domain"],
  policy: ["domain"],
  saga: ["domain"],
  rewrite: ["domain"],
  compaction: ["domain"],
  external: ["contract", "domain"],
  port: ["contract", "domain", "kernel"],
  ports: ["domain"],
  handler: ["domain"],
  handlers: ["domain", "app"],
  memory: ["domain"],
  adapter: ["host"],
  http: ["host"],
  "test-layer": ["host", "driver"],
  host: ["host", "app"],
  cron: ["host"],
  singleton: ["host"],
  cli: ["host"],
  toolkit: ["host"],
  mcp: ["host"],
  route: ["host", "app"],
  config: ["host", "app", "driver"],
  table: ["host"],
  relations: ["host"],
  screen: ["web", "app"],
  atoms: ["web", "client", "review", "app", "library"],
  runtime: ["web", "client", "review", "app", "library"],
  form: ["web"],
  service: ["kernel", "driver", "infra", "ontology", "tool", "app"],
  errors: ["kernel", "driver", "tool", "library"],
  layer: ["app"],
  main: ["local", "web", "ontology", "tool", "app", "host", "driver"],
  stack: ["infra"],
  data: ["web", "review", "ontology", "tool", "app", "library"],
  vocab: ["kernel", "library"],
  metrics: ["domain", "host", "driver", "app", "library"],
  component: ["web", "review", "app", "library"],
  hook: ["web", "driver", "review", "app", "library"],
  browser: ["local", "web", "client", "review", "app", "library"],
  check: ["tool"],
  task: ["tool"],
  fixture: ["tool"]
}

const folders: Readonly<Record<string, string>> = {
  command: "commands",
  event: "events",
  id: "values",
  value: "values"
}

const renamed: Readonly<Record<string, string>> = { store: "port", gateway: "port", hooks: "hook" }

const internalError = (layer: string, source: string, base: string) => {
  if (layer === "web") {
    return source === "internal/identity.ts"
      ? undefined
      : "Only src/internal/identity.ts belongs inside internal/ in web."
  }
  return base !== "index.ts" && /^[a-z][a-zA-Z0-9]*\.ts$/u.test(base)
    ? undefined
    : `Name ${base} in camelCase without a file kind or index barrel inside internal/.`
}

const ownerError = (layer: string, source: string, base: string, kind: string) => {
  const replacement = R.get(renamed, kind)
  if (O.isSome(replacement)) return `Replace .${kind} with .${replacement.value} in ${base}.`
  if (layer === "host" && kind === "main" && source !== "bin.main.ts") return "Move the host entry to src/bin.main.ts."
  const allowed = R.get(owners, kind)
  if (O.isNone(allowed)) return `Unknown file kind .${kind} in ${base}. Choose a registered kind for ${layer}.`
  if (!A.contains(allowed.value, layer))
    return `Move ${base} out of ${layer}. Allowed owners: ${A.join(allowed.value, ", ")}.`
  return undefined
}

const publicFileError = (layer: string, source: string, base: string) => {
  const segments = Str.split(base, ".")
  if (segments.length !== 3 || A.headNonEmpty(segments) === "")
    return `Name ${base} with a stem and one file kind, such as Name.kind.ts.`
  const extension = A.lastNonEmpty(segments)
  const name = Str.slice(0, -extension.length - 1)(base)
  const kind = A.lastNonEmpty(Str.split(name, "."))
  const error = ownerError(layer, source, base, kind)
  if (error !== undefined) return error
  const expected = kind === "component" || kind === "screen" ? "tsx" : "ts"
  if (extension !== expected) return `Rename ${base} to ${name}.${expected}.`
  const folder = R.get(folders, kind)
  if (O.isSome(folder) && !Str.endsWith(`/${folder.value}/${base}`)(`/${source}`)) {
    return `Move ${base} to ${folder.value}/${base} in its module.`
  }
  return undefined
}

const placementError = (file: string): string | undefined => {
  const match = /(?:^|\/)packages\/[^/]+\/(?:domain|contract|web|host|local)(?=\/src\/.+\.[cm]?tsx?$)/u.exec(file)
  if (match === null) return
  const source = Str.slice(match.index + match[0].length + "/src/".length)(file)
  const layer = Str.endsWith("packages/shared/domain")(match[0]) ? "kernel" : A.lastNonEmpty(Str.split(match[0], "/"))
  const base = A.lastNonEmpty(Str.split(source, "/"))
  if (Str.includes("/internal/")(`/${source}`)) return internalError(layer, source, base)
  if (base === "index.ts") return
  return publicFileError(layer, source, base)
}

/**
 * Check slice and shared kernel source filenames against the file kinds, owners and folders.
 *
 * **Example** (Find the model layout rule)
 *
 * ```ts
 * import { ok } from "node:assert/strict"
 * import plugin from "@beep/lint-rules/oxlint"
 *
 * ok(plugin.rules["model-file-folder"])
 * ```
 *
 * @category tools
 */
export default defineRule({
  meta: {
    type: "problem",
    docs: { description: "Check slice and shared kernel file kinds, layers, extensions and folders" }
  },
  create(context) {
    const message = placementError(toRepoPath(context.filename, context.cwd))
    if (message === undefined) return {}
    return {
      Program(node) {
        context.report({ node, message })
      }
    }
  }
})
