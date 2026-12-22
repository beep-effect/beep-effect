/**
 * The manifest `beep models init` writes when none exists yet.
 *
 * **Details**
 *
 * The seed is the census made executable: every binding is a routing concept
 * the surface census named, and every target is a file the repo census or the
 * `$HOME` sweep found holding a model id. It encodes the effort the *operator*
 * ratified — `medium` for `codex.heavy` and `codex.plan` — which is why the
 * very first `check` run is expected to report the `xhigh` and `high` copies
 * as `stale` rather than silently adopting them.
 *
 * R16 (2026-12-16) pins Neon orchestration, Astra workers and direct Fable sessions.
 * Separate review-panel sessions use Astra, Fable, and Grok at xhigh; Muse is
 * opt-in only, and Junie launch and volume routes sit outside fallback chains.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { A } from "@beep/utils";
import * as DateTime from "effect/DateTime";
import * as O from "effect/Option";
import { BOUND_MODEL_SEGMENT } from "./Models.locator.service.ts";
import {
  BindingFilter,
  EffortDisplayLabel,
  LocatorBinding,
  ModelBinding,
  ModelSyncTarget,
  ModelsManifest,
  SupersededModel,
} from "./Models.manifest.schemas.ts";
import type { EffortLevel, ModelId } from "@beep/ai-sync/ModelCatalog.schemas";
import type {
  Locator,
  LocatorField,
  LocatorRender,
  RoutingRole,
  RoutingSurface,
  TargetId,
  TargetRoot,
} from "./Models.manifest.schemas.ts";

const modelId = (value: string): ModelId => value as ModelId;
const targetId = (value: string): TargetId => value as TargetId;

const verbatim: LocatorRender = { _tag: "verbatim" };

const jetBrainsEffortLabels: LocatorRender = {
  _tag: "effort-display-label",
  labels: [
    EffortDisplayLabel.make({ effort: "low", label: "Low" }),
    EffortDisplayLabel.make({ effort: "medium", label: "Medium" }),
    EffortDisplayLabel.make({ effort: "high", label: "High" }),
    EffortDisplayLabel.make({ effort: "xhigh", label: "Extra High" }),
    EffortDisplayLabel.make({ effort: "max", label: "Max" }),
    EffortDisplayLabel.make({ effort: "ultra", label: "Ultra" }),
  ],
};

const binding = (
  role: RoutingRole,
  surface: RoutingSurface,
  id: string,
  effort: O.Option<EffortLevel>,
  supersedes: ReadonlyArray<string> = [],
  note: O.Option<string> = O.none()
): ModelBinding =>
  ModelBinding.make({
    role,
    surface,
    modelId: modelId(id),
    effort,
    supersedes: A.map(supersedes, modelId),
    note,
  });

const codexDefault = O.some("R16: Astra medium for delegated work and planning.");
const cursorFallback = O.some("Cursor worker on the medium seat.");
const grokFallback = O.some("Grok Build worker at medium.");
const opusChildren = O.some("Direct Claude children use the full Opus id.");
const fableOrchestrator = O.some("Direct Claude Code default under R16.");
const reviewPanel = O.some(
  "Independent review panel member; a session separate from the orchestrator, effort passed at launch."
);
const museOptIn = O.some("claudem; opt-in only, never part of a fallback chain.");
const junieDefault = O.some("Interactive launch default (~/.junie/settings.json modelForLaunch).");
const junieVolume = O.some(
  "Spend-down volume route on the JetBrains AI Pro pool; outside the fallback chains; Junie never delegates onward. Stays on Opus 5.5: Junie 26.12.2 rejects claude-opus-5-6 (2026-12-21)."
);
const x47 = O.some("x_search injection verified on grok-4.7 through CLIProxyAPI 2026-10-14.");

const at = (role: RoutingRole, surface: RoutingSurface, field: LocatorField): LocatorBinding =>
  LocatorBinding.make({ role, surface, field });

const block = (blockId: string, filter: BindingFilter, includeSuperseded: boolean): Locator => ({
  _tag: "md-generated-block",
  blockId,
  filter,
  includeSuperseded,
});

const tomlKey = (key: string, bindingRef: LocatorBinding, render: LocatorRender = verbatim): Locator => ({
  _tag: "toml-top-level-key",
  binding: bindingRef,
  render,
  key,
});

const target = (
  id: string,
  root: TargetRoot,
  path: string,
  optional: boolean,
  locators: ReadonlyArray<Locator>
): ModelSyncTarget =>
  ModelSyncTarget.make({
    id: targetId(id),
    root,
    path,
    optional,
    locators,
  });

const codexPluginSeat = (id: string, root: TargetRoot, path: string): ModelSyncTarget =>
  target(id, root, path, true, [
    tomlKey("model", at("codex.heavy", "codex-plugin", "model")),
    tomlKey("model_reasoning_effort", at("codex.heavy", "codex-plugin", "effort")),
  ]);

const codexConfig = (id: string, root: TargetRoot, path: string): ModelSyncTarget =>
  target(id, root, path, true, [
    tomlKey("model", at("codex.heavy", "codex-cli", "model")),
    tomlKey("model_reasoning_effort", at("codex.heavy", "codex-cli", "effort")),
    tomlKey("plan_mode_reasoning_effort", at("codex.plan", "codex-cli", "effort")),
  ]);

const doctrineEffort: Locator = {
  _tag: "line-value",
  binding: at("codex.heavy", "codex-cli", "effort"),
  render: verbatim,
  linePrefix: "",
  before: 'model_reasoning_effort="',
  after: '"',
};

const repoExampleModels = (id: string, path: string, role: RoutingRole, surface: RoutingSurface): ModelSyncTarget =>
  target(id, "repo", path, false, [
    {
      _tag: "line-value",
      binding: at(role, surface, "model"),
      render: verbatim,
      linePrefix: " *",
      before: 'model: "',
      after: '"',
    },
  ]);

const exampleModels = (id: string, path: string, role: RoutingRole, surface: RoutingSurface): ModelSyncTarget =>
  repoExampleModels(id, `packages/tooling/tool/cli/src/commands/${path}`, role, surface);

const codexLauncher = (id: string, path: string): ModelSyncTarget =>
  target(id, "home", path, true, [
    {
      _tag: "xml-attribute",
      binding: at("codex.heavy", "jetbrains-codex", "model"),
      render: verbatim,
      elementSelector: 'option[name="model"]',
      attribute: "value",
    },
    {
      _tag: "xml-attribute",
      binding: at("codex.heavy", "jetbrains-codex", "effort"),
      render: jetBrainsEffortLabels,
      elementSelector: 'option[name="modelReasoningEffort"]',
      attribute: "value",
    },
  ]);

const agentRollout = (id: string, path: string): ModelSyncTarget =>
  target(id, "home", path, true, [
    {
      _tag: "xml-escaped-json-attribute",
      binding: at("child.lightweight", "proxy-workflow", "model"),
      render: verbatim,
      elementSelector: 'option[name="options"]',
      attribute: "value",
      jsonPointer: ["0", "model"],
    },
  ]);

const seedBindings: ReadonlyArray<ModelBinding> = [
  binding("child.heavy", "claude-code", "claude-opus-5-6", O.some("medium"), ["claude-opus-5-5"], opusChildren),
  binding(
    "codex.heavy",
    "codex-cli",
    "gpt-6.3-astra",
    O.some("medium"),
    ["gpt-6.2-sol", "gpt-6.1-sol", "gpt-6-sol", "gpt-5.6-sol"],
    codexDefault
  ),
  binding(
    "codex.heavy",
    "codex-plugin",
    "gpt-6.3-astra",
    O.some("medium"),
    ["gpt-6.2-sol", "gpt-6.1-sol", "gpt-6-sol", "gpt-5.6-sol"],
    codexDefault
  ),
  binding(
    "codex.heavy",
    "proxy-workflow",
    "gpt-6.3-astra",
    O.some("medium"),
    ["gpt-6.2-sol", "gpt-6.1-sol", "gpt-6-sol", "gpt-5.6-sol"],
    codexDefault
  ),
  binding(
    "codex.heavy",
    "jetbrains-codex",
    "gpt-6.3-astra",
    O.some("medium"),
    ["gpt-6.2-sol", "gpt-6.1-sol", "gpt-6-sol", "gpt-5.6-sol"],
    codexDefault
  ),
  binding(
    "codex.plan",
    "codex-cli",
    "gpt-6.3-astra",
    O.some("medium"),
    ["gpt-6.2-sol", "gpt-6.1-sol", "gpt-6-sol"],
    codexDefault
  ),
  binding(
    "fallback.cursor",
    "cursor-seat",
    "claude-opus-5-6-medium",
    O.none(),
    ["claude-opus-5-5-medium"],
    cursorFallback
  ),
  binding("fallback.grok", "grok-cli", "grok-4.7", O.some("medium"), [], grokFallback),
  binding("child.lightweight", "proxy-workflow", "gpt-6-luna", O.none(), ["gpt-5.6-luna"]),
  binding("research.web", "grok-cli", "grok-4.7", O.some("xhigh"), ["grok-4.6", "grok-4.5"], x47),
  binding("research.web", "proxy-workflow", "grok-4.7", O.none(), ["grok-4.6", "grok-4.5"], x47),
  binding("orchestrator", "claude-code", "claude-fable-5-2", O.some("medium"), ["claude-fable-5-1"], fableOrchestrator),
  binding("orchestrator", "antigravity", "gemini-pro-orchestrator-neon", O.none()),
  binding("orchestrator", "codex-cli", "gpt-6.3-astra", O.some("medium")),
  binding("review.panel", "codex-cli", "gpt-6.3-astra", O.some("xhigh"), ["gpt-6.2-astra", "gpt-6-astra"], reviewPanel),
  binding("review.panel", "claude-code", "claude-fable-5-2", O.some("xhigh"), ["claude-fable-5-1"], reviewPanel),
  binding("review.panel", "grok-cli", "grok-4.7", O.some("xhigh"), [], reviewPanel),
  binding("muse.opt-in", "proxy-workflow", "muse-wonder-1.0", O.some("medium"), ["muse-spark-1.3"], museOptIn),
  binding("junie.default", "junie-cli", "gemini-3-flash-preview", O.none(), [], junieDefault),
  binding("junie.volume", "junie-cli", "claude-opus-5-5", O.none(), [], junieVolume),
  binding("cursor.volume", "cursor-seat", "composer-2.5", O.none()),
  binding("cursor.review", "cursor-seat", "claude-opus-5-6-high", O.none(), [
    "claude-opus-5-5-high",
    "claude-opus-5-thinking-high",
  ]),
  binding("cursor.mechanical", "cursor-seat", "composer-2.5", O.none()),
  binding("qa.judge", "claude-code", "claude-opus-5-6", O.none(), ["claude-opus-5-5"], opusChildren),
  binding("deprecated.routable", "proxy-workflow", "gpt-daybreak-blue-latest", O.none()),
];

const retiredAt = DateTime.makeUnsafe("2026-09-22T00:00:00Z");

const seedSuperseded: ReadonlyArray<SupersededModel> = [
  SupersededModel.make({
    id: modelId("claude-opus-5-5-medium"),
    retiredAt: DateTime.makeUnsafe("2026-12-21T00:00:00Z"),
    replacedBy: O.some(modelId("claude-opus-5-6-medium")),
    note: O.some("Superseded by R17."),
  }),
  SupersededModel.make({
    id: modelId("claude-opus-5-5-high"),
    retiredAt: DateTime.makeUnsafe("2026-12-21T00:00:00Z"),
    replacedBy: O.some(modelId("claude-opus-5-6-high")),
    note: O.some("Superseded by R17."),
  }),
  SupersededModel.make({
    id: modelId("gpt-6.2-sol"),
    retiredAt: DateTime.makeUnsafe("2026-12-16T00:00:00Z"),
    replacedBy: O.some(modelId("gpt-6.3-astra")),
    note: O.some("Superseded by R16."),
  }),
  SupersededModel.make({
    id: modelId("gpt-6.2-astra"),
    retiredAt: DateTime.makeUnsafe("2026-12-16T00:00:00Z"),
    replacedBy: O.some(modelId("gpt-6.3-astra")),
    note: O.some("Superseded by R16."),
  }),
  SupersededModel.make({
    id: modelId("claude-fable-5-1"),
    retiredAt: DateTime.makeUnsafe("2026-12-16T00:00:00Z"),
    replacedBy: O.some(modelId("claude-fable-5-2")),
    note: O.some("Superseded by R16."),
  }),
  SupersededModel.make({
    id: modelId("gpt-6.1-sol"),
    retiredAt: DateTime.makeUnsafe("2026-11-27T00:00:00Z"),
    replacedBy: O.some(modelId("gpt-6.3-astra")),
    note: O.some("Superseded by the Codex default."),
  }),
  SupersededModel.make({
    id: modelId("gpt-6-astra"),
    retiredAt: DateTime.makeUnsafe("2026-11-29T00:00:00Z"),
    replacedBy: O.some(modelId("gpt-6.3-astra")),
    note: O.some("Superseded by the Codex review seat."),
  }),
  SupersededModel.make({
    id: modelId("gpt-5.6-sol"),
    retiredAt,
    replacedBy: O.some(modelId("gpt-6.3-astra")),
    note: O.some("Superseded as the token-heavy Codex default on 2026-09-08."),
  }),
  SupersededModel.make({
    id: modelId("gpt-6-sol"),
    retiredAt: DateTime.makeUnsafe("2026-10-14T00:00:00Z"),
    replacedBy: O.some(modelId("gpt-6.3-astra")),
    note: O.some("Previous-generation workhorse per the Codex catalog; picker drift 2026-10-14."),
  }),
  SupersededModel.make({
    id: modelId("grok-4.6"),
    retiredAt: DateTime.makeUnsafe("2026-10-14T00:00:00Z"),
    replacedBy: O.some(modelId("grok-4.7")),
    note: O.none(),
  }),
  SupersededModel.make({
    id: modelId("gpt-5.6-luna"),
    retiredAt: DateTime.makeUnsafe("2026-10-14T00:00:00Z"),
    replacedBy: O.some(modelId("gpt-6-luna")),
    note: O.none(),
  }),
  SupersededModel.make({
    id: modelId("claude-opus-5"),
    retiredAt: DateTime.makeUnsafe("2026-10-14T00:00:00Z"),
    replacedBy: O.some(modelId("claude-opus-5-6")),
    note: O.none(),
  }),
  SupersededModel.make({
    id: modelId("claude-opus-5-thinking-high"),
    retiredAt: DateTime.makeUnsafe("2026-10-14T00:00:00Z"),
    replacedBy: O.some(modelId("claude-opus-5-6-high")),
    note: O.none(),
  }),
  SupersededModel.make({
    id: modelId("muse-spark-1.3"),
    retiredAt: DateTime.makeUnsafe("2026-10-14T00:00:00Z"),
    replacedBy: O.some(modelId("muse-wonder-1.0")),
    note: O.none(),
  }),
  SupersededModel.make({
    id: modelId("grok-4.5"),
    retiredAt,
    replacedBy: O.some(modelId("grok-4.6")),
    note: O.none(),
  }),
  SupersededModel.make({
    id: modelId("gpt-5.4"),
    retiredAt,
    replacedBy: O.none(),
    note: O.none(),
  }),
  SupersededModel.make({
    id: modelId("gpt-5.4-mini"),
    retiredAt,
    replacedBy: O.none(),
    note: O.none(),
  }),
];

const allBindings = BindingFilter.make({ roles: [], surfaces: [] });
const cursorSeats = BindingFilter.make({ roles: [], surfaces: ["cursor-seat"] });
const onlyRoles = (roles: ReadonlyArray<RoutingRole>): BindingFilter => BindingFilter.make({ roles, surfaces: [] });

const seedTargets: ReadonlyArray<ModelSyncTarget> = [
  target("repo.agents-md", "repo", "AGENTS.md", false, [block("volume-pools", allBindings, true), doctrineEffort]),
  target("repo.docs.agent-pools", "repo", "docs/runbooks/agent-pools.md", false, [
    block("cursor-seats", cursorSeats, true),
  ]),
  target("repo.skills.browser-qa-loop", "repo", ".claude/skills/browser-qa-loop/SKILL.md", false, [
    block("qa-judge", onlyRoles(["qa.judge"]), false),
  ]),
  target(
    "repo.skills.browser-qa-loop.judge-prompt",
    "repo",
    ".claude/skills/browser-qa-loop/resources/judge-prompt.md",
    false,
    [block("qa-judge", onlyRoles(["qa.judge"]), false)]
  ),

  target("home.routing-skill", "home", "$HOME/.claude/skills/model-routing/SKILL.md", true, [
    block("routing-doctrine", allBindings, true),
  ]),
  target("home.claude.rules.working-style", "home", "$HOME/.claude/rules/working-style.md", true, [doctrineEffort]),
  target("home.codex.agents-md", "home", "$HOME/.codex/AGENTS.md", true, [doctrineEffort]),
  target("home.cliproxyapi.dankstation", "home", "$HOME/YeeBois/workstation-apps/CLIProxyAPI/DANKSTATION.md", true, [
    block("deprecated-routable", onlyRoles(["deprecated.routable"]), true),
  ]),

  codexConfig("home.codex.config", "home", "$HOME/.codex/config.toml"),
  codexConfig("home.jetbrains.air.codex.config", "home", "$HOME/.config/JetBrains/Air/.codex/config.toml"),
  target("home.grok.config", "home", "$HOME/.grok/config.toml", true, [
    {
      _tag: "toml-table-key",
      binding: at("fallback.grok", "grok-cli", "model"),
      render: verbatim,
      table: "models",
      key: "default",
    },
    {
      _tag: "toml-table-key",
      binding: at("fallback.grok", "grok-cli", "effort"),
      render: verbatim,
      table: "models",
      key: "default_reasoning_effort",
    },
  ]),
  target("home.claude.settings", "home", "$HOME/.claude/settings.json", true, [
    {
      _tag: "json-key",
      binding: at("orchestrator", "claude-code", "model"),
      render: verbatim,
      pointer: ["model"],
      fallbacks: [],
    },
    {
      _tag: "json-key",
      binding: at("orchestrator", "claude-code", "effort"),
      render: verbatim,
      pointer: ["modelSettings", BOUND_MODEL_SEGMENT, "effortLevel"],
      fallbacks: [["effortLevel"]],
    },
    {
      _tag: "json-key",
      binding: at("child.heavy", "claude-code", "effort"),
      render: verbatim,
      pointer: ["modelSettings", BOUND_MODEL_SEGMENT, "effortLevel"],
      fallbacks: [],
    },
  ]),
  target("home.junie.settings", "home", "$HOME/.junie/settings.json", true, [
    {
      _tag: "json-key",
      binding: at("junie.default", "junie-cli", "model"),
      render: verbatim,
      pointer: ["modelForLaunch"],
      fallbacks: [],
    },
  ]),
  target("home.proxy-wrappers", "home", "$HOME/.config/beep/proxy-wrappers.zsh", true, [
    {
      _tag: "shell-assign",
      binding: at("codex.heavy", "proxy-workflow", "model-effort-suffix"),
      render: verbatim,
      variable: "--model",
      within: O.some("claudex"),
    },
    {
      _tag: "shell-assign",
      binding: at("research.web", "proxy-workflow", "model"),
      render: verbatim,
      variable: "--model",
      within: O.some("claudeg"),
    },
    {
      _tag: "shell-assign",
      binding: at("muse.opt-in", "proxy-workflow", "model-effort-suffix"),
      render: verbatim,
      variable: "--model",
      within: O.some("claudem"),
    },
    {
      _tag: "shell-assign",
      binding: at("child.lightweight", "proxy-workflow", "model"),
      render: verbatim,
      variable: "ANTHROPIC_DEFAULT_HAIKU_MODEL",
      within: O.none(),
    },
  ]),
  codexLauncher(
    "home.jetbrains.webstorm-2026-3.codex-launcher",
    "$HOME/.config/JetBrains/WebStorm2026.3/options/CodexLauncher.xml"
  ),
  codexLauncher(
    "home.jetbrains.webstorm-2026-2.codex-launcher",
    "$HOME/.config/JetBrains/WebStorm2026.2/options/CodexLauncher.xml"
  ),
  agentRollout(
    "home.jetbrains.rustrover-2026-2.agent-rollout",
    "$HOME/.config/JetBrains/RustRover2026.2/options/DefaultAgentRollout.xml"
  ),
  agentRollout(
    "home.jetbrains.rustrover-2026-1.agent-rollout",
    "$HOME/.config/JetBrains/RustRover2026.1/options/DefaultAgentRollout.xml"
  ),
  codexPluginSeat(
    "home.agents.impeccable.finish-reviewer",
    "home",
    "$HOME/.agents/skills/impeccable/agents/impeccable_finish_reviewer.toml"
  ),
  codexPluginSeat(
    "home.agents.impeccable.documenter",
    "home",
    "$HOME/.agents/skills/impeccable/agents/impeccable_documenter.toml"
  ),
  codexPluginSeat(
    "home.agents.impeccable.asset-producer",
    "home",
    "$HOME/.agents/skills/impeccable/agents/impeccable_asset_producer.toml"
  ),
  codexPluginSeat(
    "home.agents.impeccable.manual-edit-applier",
    "home",
    "$HOME/.agents/skills/impeccable/agents/impeccable_manual_edit_applier.toml"
  ),
  repoExampleModels(
    "repo.examples.qa-inventory",
    "packages/tooling/library/qa-capture/src/QaInventory.schemas.ts",
    "qa.judge",
    "claude-code"
  ),
  exampleModels("repo.examples.qa-judge-check", "Qa/JudgeCheck.ts", "qa.judge", "claude-code"),
  exampleModels("repo.examples.qa-render", "Qa/Qa.render.ts", "qa.judge", "claude-code"),
  exampleModels("repo.examples.yeet-provenance", "Yeet/internal/Provenance.ts", "codex.heavy", "codex-plugin"),
  exampleModels("repo.examples.yeet-resume", "Yeet/internal/Resume.ts", "codex.heavy", "codex-plugin"),
  target("repo.code.qa-judge-pack", "repo", "packages/tooling/tool/cli/src/commands/Qa/JudgePack.ts", false, [
    {
      _tag: "line-value",
      binding: at("qa.judge", "claude-code", "model"),
      render: verbatim,
      linePrefix: "",
      before: 'judge model: "',
      after: '"',
    },
  ]),
];

/**
 * The manifest `beep models init` writes into an empty slot.
 *
 * **Details**
 *
 * Twenty-seven bindings cover the routing concepts the census named; the targets
 * reflect the 2026-10-14 rulings and are the repo rows of ruling 9 plus the home rows of ruling 7 and the
 * `$HOME` sweep. Home paths are written `$HOME/…` rather than absolute, so the
 * file stays portable and safe to read aloud.
 *
 * **Example** (Count the seeded bindings)
 *
 * ```ts
 * import { seedModelsManifest } from "@beep/repo-cli/commands/Models"
 *
 * console.log(seedModelsManifest.version) // "beep-models/v1"
 * console.log(seedModelsManifest.bindings.length) // 27
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export const seedModelsManifest: ModelsManifest = ModelsManifest.make({
  version: "beep-models/v1",
  bindings: seedBindings,
  targets: seedTargets,
  superseded: seedSuperseded,
});
