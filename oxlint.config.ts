import type { OxlintConfig } from "oxlint"

const paths = [
  { name: "@iarna/toml", message: "Use `effect/encoding/Toml`." },
  { name: "async-retry", message: "Use `effect/Schedule` with Effect.retry from `effect/Effect`." },
  { name: "axios", message: "Use `effect/http/HttpClient`." },
  { name: "bottleneck", message: "Use `effect/Semaphore`, or `effect/persistence/RateLimiter` for rate limits." },
  { name: "csv-parse", message: "Use `effect/encoding/Csv`." },
  { name: "date-fns", message: "Use `effect/DateTime` and `effect/Duration`." },
  { name: "dayjs", message: "Use `effect/DateTime` and `effect/Duration`." },
  { name: "eventemitter3", message: "Use `effect/PubSub`." },
  {
    name: "fast-glob",
    message: "Use `effect/Glob` to match paths and the `glob` method of `effect/FileSystem` to find them."
  },
  { name: "fast-xml-parser", message: "Use `effect/encoding/Xml`." },
  { name: "fp-ts", message: "Use `effect/Effect`, `effect/Result` and `effect/Option`." },
  {
    name: "glob",
    message: "Use `effect/Glob` to match paths and the `glob` method of `effect/FileSystem` to find them."
  },
  {
    name: "immer",
    message: "Use `effect/Struct` and the `effect/Array` and `effect/Record` updaters for immutable updates."
  },
  { name: "immutable", message: "Use `effect/HashMap`, `effect/HashSet` and `effect/Chunk`." },
  { name: "io-ts", message: "Use `effect/Schema`; the repo's schema home is `@beep/schema`." },
  { name: "joi", message: "Use `effect/Schema`; the repo's schema home is `@beep/schema`." },
  { name: "js-yaml", message: "Use `effect/encoding/Yaml`." },
  {
    name: "lodash",
    message:
      "Use the Effect data modules `effect/Array`, `effect/Record`, `effect/Struct`, `effect/String` and `effect/Function`."
  },
  {
    name: "lodash-es",
    message:
      "Use the Effect data modules `effect/Array`, `effect/Record`, `effect/Struct`, `effect/String` and `effect/Function`."
  },
  { name: "luxon", message: "Use `effect/DateTime` and `effect/Duration`." },
  {
    name: "micromatch",
    message: "Use `effect/Glob` to match paths and the `glob` method of `effect/FileSystem` to find them."
  },
  {
    name: "minimatch",
    message: "Use `effect/Glob` to match paths and the `glob` method of `effect/FileSystem` to find them."
  },
  { name: "moment", message: "Use `effect/DateTime` and `effect/Duration`." },
  { name: "nanoid", message: "Use `effect/crypto/SecureRandom`." },
  { name: "neverthrow", message: "Use `effect/Effect`, `effect/Result` and `effect/Option`." },
  { name: "node-fetch", message: "Use `effect/http/HttpClient`." },
  { name: "p-limit", message: "Use `effect/Semaphore`, or `effect/persistence/RateLimiter` for rate limits." },
  { name: "p-queue", message: "Use `effect/Semaphore`, or `effect/persistence/RateLimiter` for rate limits." },
  { name: "p-retry", message: "Use `effect/Schedule` with Effect.retry from `effect/Effect`." },
  { name: "papaparse", message: "Use `effect/encoding/Csv`." },
  {
    name: "picomatch",
    message: "Use `effect/Glob` to match paths and the `glob` method of `effect/FileSystem` to find them."
  },
  {
    name: "ramda",
    message:
      "Use the Effect data modules `effect/Array`, `effect/Record`, `effect/Struct`, `effect/String` and `effect/Function`."
  },
  { name: "rxjs", message: "Use `effect/Stream` and `effect/PubSub`." },
  { name: "semver", message: "Use `effect/SemVer` and `effect/SemVerRange`." },
  { name: "smol-toml", message: "Use `effect/encoding/Toml`." },
  { name: "superstruct", message: "Use `effect/Schema`; the repo's schema home is `@beep/schema`." },
  { name: "tar", message: "Use `effect/encoding/Tar`." },
  { name: "toml", message: "Use `effect/encoding/Toml`." },
  {
    name: "uuid",
    message:
      "Use `effect/crypto/SecureRandom` (uuidV4, uuidV7), or `effect/crypto/Digest` for name-based ids. uuid is not a repository dependency."
  },
  { name: "valibot", message: "Use `effect/Schema`; the repo's schema home is `@beep/schema`." },
  { name: "ws", message: "Use `effect/socket/Socket`." },
  { name: "yup", message: "Use `effect/Schema`; the repo's schema home is `@beep/schema`." },
  { name: "zod", message: "Use `effect/Schema`; the repo's schema home is `@beep/schema`." }
]
const patterns = [
  {
    regex: "^effect(?:/[a-z][a-z-]*)*$",
    message: 'Import the module itself, such as "effect/Effect" or "effect/http/HttpClient".'
  },
  { group: ["date-fns/**"], message: "Use `effect/DateTime` and `effect/Duration`." },
  { group: ["fp-ts/**"], message: "Use `effect/Effect`, `effect/Result` and `effect/Option`." },
  { group: ["io-ts/**"], message: "Use `effect/Schema`; the repo's schema home is `@beep/schema`." },
  {
    group: ["lodash/**"],
    message:
      "Use the Effect data modules `effect/Array`, `effect/Record`, `effect/Struct`, `effect/String` and `effect/Function`."
  },
  {
    group: ["lodash-es/**"],
    message:
      "Use the Effect data modules `effect/Array`, `effect/Record`, `effect/Struct`, `effect/String` and `effect/Function`."
  },
  {
    group: ["ramda/**"],
    message:
      "Use the Effect data modules `effect/Array`, `effect/Record`, `effect/Struct`, `effect/String` and `effect/Function`."
  },
  { group: ["rxjs/**"], message: "Use `effect/Stream` and `effect/PubSub`." },
  {
    group: ["uuid/**"],
    message:
      "Use `effect/crypto/SecureRandom` (uuidV4, uuidV7), or `effect/crypto/Digest` for name-based ids. uuid is not a repository dependency."
  },
  { group: ["zod/**"], message: "Use `effect/Schema`; the repo's schema home is `@beep/schema`." }
]
const testImports = [
  {
    name: "vitest",
    allowImportNames: ["vi"],
    message: 'Import from "@effect/vitest". Only vi may come from "vitest".'
  },
  { name: "fast-check", message: 'Import "effect/testing/FastCheck".' }
]
const packageSource = {
  group: ["**/../**/src", "**/../**/src/**", "!**/../**/fixtures/**/src", "!**/../**/fixtures/**/src/**"],
  message: "Import package source through its @beep/* alias."
}
const archive = {
  regex: "^(?:fflate|saxes|fast-xml-validator)(?:/|$)",
  message: "Use effect/encoding/Zip and effect/encoding/Xml in production source."
}
const restricted = (
  modules = paths,
  groups: Array<(typeof patterns)[number]> = patterns
): NonNullable<OxlintConfig["rules"]> => ({
  "no-restricted-imports": ["error", { paths: modules, patterns: groups }]
})

const config: OxlintConfig = {
  plugins: ["nextjs", "oxc", "typescript", "unicorn", "import", "react", "jsx-a11y"],
  categories: {
    correctness: "error",
    suspicious: "off",
    perf: "off",
    style: "off",
    pedantic: "off",
    restriction: "off",
    nursery: "off"
  },
  jsPlugins: ["./packages/tooling/policy-pack/lint-rules/src/rules/index.ts"],
  ignorePatterns: [
    "**/dist/**",
    "**/build/**",
    "**/node_modules/**",
    "**/.next/**",
    "**/.turbo/**",
    "**/coverage/**",
    ".repos/**",
    ".codex/**",
    ".agents/**",
    ".claude/skills/better-ui/**",
    ".claude/skills/extract-taste/**",
    ".claude/skills/grill-me/**",
    ".claude/skills/improve/**",
    ".claude/skills/interface-design/**",
    ".claude/skills/portless/**",
    ".claude/skills/shadcn/**",
    ".claude/skills/teach/**",
    ".claude/skills/turborepo/**",
    ".claude/skills/ui-sdk/**",
    "docs/generated/**",
    "goals/**",
    ".semgrep/**",
    "explorations/**"
  ],
  rules: {
    "sort-imports": ["error", { ignoreDeclarationSort: true, ignoreCase: false }],
    "beep/no-comments": "error",
    "beep/no-inline-suppression": "error",
    "beep/no-js-extension-imports": "error",
    "beep/no-opaque-instance-fields": "error",
    "beep/no-manual-effect-runtime-in-tests": "error",
    "beep/no-exported-data-type-in-domain": "error",
    "beep/direction-classes": "error",
    "beep/component-names": "error",
    "beep/model-file-folder": "error",
    "beep/model-role-exports": "error",
    "beep/model-role-imports": "error",
    "beep/namespace-node-imports": "warn",
    "beep/no-global-process-runtime": "warn",
    "beep/no-direct-process-io": "error",
    "beep/no-inline-schema-compile": "error",
    "beep/no-effect-barrel-reference": "error",
    "no-var": "error",
    "no-debugger": "error",
    "no-eval": "error",
    "no-console": "error",
    "typescript/no-explicit-any": "error",
    "no-useless-constructor": "error",
    "typescript/prefer-as-const": "error",
    "default-param-last": "error",
    "typescript/prefer-enum-initializers": "error",
    "react/self-closing-comp": "error",
    "unicorn/prefer-number-properties": "error",
    "typescript/no-inferrable-types": "error",
    "no-else-return": "error",
    "react/no-danger": "error",
    "import/no-empty-named-blocks": "error",
    "unicorn/prefer-array-flat-map": "error",
    "typescript/consistent-type-imports": [
      "error",
      { disallowTypeAnnotations: false, fixStyle: "separate-type-imports" }
    ],
    "arrow-body-style": ["error", "as-needed"],
    "one-var": ["error", "never"],
    "import/consistent-type-specifier-style": ["error", "prefer-top-level"],
    "no-unused-vars": ["error", { argsIgnorePattern: "^_", varsIgnorePattern: "^_" }],
    "no-control-regex": "off",
    "require-yield": "off",
    "typescript/no-unsafe-declaration-merging": "off",
    "jsx-a11y/prefer-tag-over-role": "off",
    "jsx-a11y/no-noninteractive-element-interactions": "off",
    "unicorn/no-new-array": "off",
    "unicorn/prefer-string-starts-ends-with": "off",

    "unicorn/no-useless-spread": "off",
    "unicorn/no-useless-fallback-in-spread": "off",

    "jsx-a11y/anchor-ambiguous-text": "error",
    "react/button-has-type": "error",
    "no-regex-spaces": "error",
    "unicorn/prefer-array-flat": "error",
    "no-extra-label": "error",
    "no-lone-blocks": "error",
    "unicorn/no-useless-switch-case": "error",
    "no-unneeded-ternary": "error",
    "typescript/no-unnecessary-type-constraint": "error",
    "unicorn/prefer-date-now": "error",
    "unicorn/prefer-array-index-of": "error",
    "prefer-numeric-literals": "error",
    "prefer-regex-literals": "error",
    "no-constructor-return": "error",
    "no-inner-declarations": "error",
    radix: "error",
    "react/jsx-no-target-blank": "error",
    "react/jsx-no-script-url": "error",
    "no-script-url": "error",
    "no-array-constructor": "error",
    "prefer-const": "error",
    "prefer-exponentiation-operator": "error",
    "typescript/prefer-literal-enum-member": "error",
    "unicorn/prefer-node-protocol": "error",
    "typescript/prefer-function-type": "error",
    "prefer-template": "error",
    "unicorn/no-document-cookie": "error",
    "typescript/no-empty-interface": ["error", { allowSingleExtends: true }],
    "no-fallthrough": "error",
    "no-label-var": "error",
    "no-proto": "error",
    "typescript/prefer-ts-expect-error": "error",
    "default-case-last": "error",
    "unicorn/no-instanceof-array": "error",
    "no-use-before-define": ["error", { functions: false, classes: false, variables: false, typedefs: false }],
    "oxc/no-const-enum": "error",
    "nextjs/google-font-display": "error",
    "nextjs/no-assign-module-variable": "off",
    "nextjs/no-head-element": "off",
    "nextjs/no-html-link-for-pages": "off",
    "nextjs/no-sync-scripts": "off",
    "oxc/approx-constant": "error",
    "oxc/misrefactored-assign-op": "error",
    "unicorn/no-this-assignment": "error",
    ...restricted()
  },
  overrides: [
    {
      files: [
        "**/fixtures/**",
        "**/__golden__/**",
        "**/__snapshots__/**",
        "**/generated/**",
        "**/*.generated.*",
        "**/*.gen.*"
      ],
      rules: { "sort-imports": "off" }
    },
    { files: ["**/*.{js,jsx,mjs,cjs}"], rules: { "no-redeclare": "error" } },
    {
      files: ["packages/tooling/tool/cli/src/commands/Git/internal/InertCommand.ts"],
      rules: { "oxc/only-used-in-recursion": "off" }
    },
    {
      files: ["**/test/**/*.{ts,tsx,mts,cts}", "**/*.{test,spec}.{ts,tsx,mts,cts,js,jsx,mjs,cjs}"],
      rules: restricted([...paths, ...testImports])
    },
    {
      files: ["**/packages/**/test/**/*.{ts,tsx}"],
      rules: restricted([...paths, ...testImports], [...patterns, packageSource])
    },
    {
      files: ["**/{packages,apps}/**/src/**"],
      excludeFiles: ["**/test/**", "**/*.test.*", "**/*.spec.*", "**/*.test-kit.*"],
      rules: restricted(paths, [...patterns, archive])
    },
    {
      files: ["**/{apps,packages}/**/*.{ts,tsx}"],
      excludeFiles: [
        "**/docs/**",
        "**/_generated/**",
        "**/test/**",
        "**/tests/**",
        "**/*.{test,spec}.{ts,tsx}",
        "**/*.stories.tsx",
        "**/*.d.ts",
        "**/*.generated.{ts,tsx}"
      ],
      rules: {
        "beep/no-direct-effect-gen-return": "error",
        "no-restricted-globals": [
          "error",
          {
            checkGlobalObject: true,
            globals: [
              { name: "Map", message: "Use effect/HashMap or effect/MutableHashMap." },
              { name: "Set", message: "Use effect/HashSet or effect/MutableHashSet." },
              { name: "WeakMap", message: "Keep it only where weak identity is required, and say why." },
              { name: "WeakSet", message: "Keep it only where weak identity is required, and say why." },
              { name: "AggregateError", message: "Use S.TaggedError from effect/Schema." },
              { name: "Error", message: "Use S.TaggedError from effect/Schema." },
              { name: "EvalError", message: "Use S.TaggedError from effect/Schema." },
              { name: "RangeError", message: "Use S.TaggedError from effect/Schema." },
              { name: "ReferenceError", message: "Use S.TaggedError from effect/Schema." },
              { name: "SyntaxError", message: "Use S.TaggedError from effect/Schema." },
              { name: "TypeError", message: "Use S.TaggedError from effect/Schema." },
              { name: "URIError", message: "Use S.TaggedError from effect/Schema." }
            ]
          }
        ],
        "no-restricted-properties": [
          "error",
          { object: "Object", property: "assign", message: "Use effect/Record or effect/Struct." },
          { object: "Object", property: "create", message: "Use effect/Record or effect/Struct." },
          { object: "Object", property: "entries", message: "Use effect/Record or effect/Struct." },
          { object: "Object", property: "freeze", message: "Use effect/Record or effect/Struct." },
          { object: "Object", property: "fromEntries", message: "Use effect/Record or effect/Struct." },
          { object: "Object", property: "hasOwn", message: "Use effect/Record or effect/Struct." },
          { object: "Object", property: "keys", message: "Use effect/Record or effect/Struct." },
          { object: "Object", property: "seal", message: "Use effect/Record or effect/Struct." },
          { object: "Object", property: "values", message: "Use effect/Record or effect/Struct." },
          { object: "Array", property: "from", message: "Use effect/Array." },
          { object: "Array", property: "isArray", message: "Use effect/Array." },
          { object: "Array", property: "of", message: "Use effect/Array." },
          { object: "Date", property: "UTC", message: "Use effect/DateTime or effect/Clock." },
          { object: "Date", property: "now", message: "Use effect/DateTime or effect/Clock." },
          { object: "Date", property: "parse", message: "Use effect/DateTime or effect/Clock." }
        ]
      }
    },
    {
      files: [
        "apps/oip-web/**",
        "apps/practice-kg-mcp/**",
        "packages/drivers/github/**",
        "packages/drivers/github-actions/**",
        "packages/drivers/occt/**",
        "packages/foundation/capability/chalk/**",
        "packages/foundation/capability/cli-kit/**",
        "packages/foundation/capability/mcp-kit/**",
        "packages/foundation/capability/observability/**",
        "packages/foundation/capability/runtime-env/**",
        "packages/foundation/capability/technical-drawing/**",
        "packages/foundation/modeling/github-commands/**",
        "packages/foundation/modeling/identity/**",
        "packages/foundation/modeling/schema/**",
        "packages/foundation/modeling/utils/**",
        "packages/foundation/ui-system/ui/**",
        "packages/law-practice/domain/**",
        "packages/tooling/infra/ci-runners/**",
        "packages/tooling/library/alchemy-aws-extras/**",
        "packages/tooling/library/alchemy-github-runners/**",
        "packages/tooling/library/mcpb-kit/**",
        "packages/tooling/library/repo-cli-kit/**",
        "packages/tooling/library/repo-utils/**",
        "packages/tooling/policy-pack/lint-rules/**",
        "packages/tooling/policy-pack/repo-configs/**",
        "packages/tooling/test-kit/repo-gate-vitest/**",
        "packages/tooling/test-kit/test-runner/**",
        "packages/tooling/tool/cli/**",
        "tools/tsgo-shim/**",
        "vitest.setup.ts",
        "vitest.shared.ts"
      ],
      rules: { "beep/no-comments": "warn" }
    },
    {
      files: ["**/.claude/**", "**/generated/**", "**/*.gen.*"],
      rules: {
        "beep/no-comments": "off",
        "beep/no-inline-suppression": "off",
        "beep/no-js-extension-imports": "off",
        "beep/no-opaque-instance-fields": "off",
        "beep/no-manual-effect-runtime-in-tests": "off",
        "beep/no-exported-data-type-in-domain": "off",
        "beep/direction-classes": "off",
        "beep/component-names": "off",
        "beep/model-file-folder": "off",
        "beep/model-role-exports": "off",
        "beep/model-role-imports": "off",
        "beep/namespace-node-imports": "off",
        "beep/no-global-process-runtime": "off",
        "beep/no-direct-process-io": "off",
        "beep/no-inline-schema-compile": "off",
        "beep/no-direct-effect-gen-return": "off",
        "no-restricted-globals": "off",
        "no-restricted-properties": "off"
      }
    },
    {
      files: [
        "explorations/**/research/**",
        "**/test/**",
        "**/__tests__/**",
        "**/*.test.*",
        "**/*.spec.*",
        "**/examples/**",
        "**/*.stories.*",
        "**/stories/**",
        "**/scripts/**",
        "**/*.bench.*",
        "**/seed/**",
        "**/seeds/**",
        "**/bin.ts",
        "**/bin-main.ts"
      ],
      rules: { "no-console": "off" }
    },
    {
      files: ["packages/foundation/capability/observability/test/fixtures/browser/optional-node.d.ts"],
      rules: { "no-var": "off" }
    },
    {
      files: ["**/ui/src/themes/theme.ts"],
      rules: { "import/no-empty-named-blocks": "off" }
    },
    {
      files: [
        "packages/foundation/modeling/schema/src/internal/email.ts",
        "packages/tooling/library/repo-workspaces/src/internal/enumerate.ts",
        "packages/foundation/capability/cli-kit/src/internal/displayWidth.ts",
        "packages/tooling/tool/cli/src/commands/Ci/CiOperational.schemas.ts",
        "packages/drivers/m365-mcp/src/OutboxAttachmentSource.ts"
      ],
      rules: { "typescript/no-inferrable-types": "off" }
    },
    {
      files: ["packages/foundation/capability/cli-kit/src/internal/displayWidth.ts"],
      rules: { "no-misleading-character-class": "off" }
    },
    {
      files: ["packages/tooling/tool/corpus-restore/src/internal/RestorationTransformations.ts"],
      rules: { "no-lone-blocks": "off" }
    },
    {
      files: [
        "packages/tooling/test-kit/test-runner/src/internal/volume.ts",
        "packages/drivers/duckdb/src/DuckDb.service.ts"
      ],
      rules: { "prefer-const": "off" }
    },
    {
      files: [
        "packages/foundation/capability/cli-kit/test/internal/renderMarkdown.coverage.test.ts",
        "packages/foundation/capability/cli-kit/test/Render.markdown.oracle.test.ts",
        "packages/foundation/capability/cli-kit/test/CliLinks.test.ts",
        "packages/foundation/ui-system/ui/test/url.test.ts"
      ],
      rules: { "no-script-url": "off" }
    },
    {
      files: [
        "packages/tooling/tool/cli/src/commands/Drawings/Drawings.intake.ts",
        "packages/tooling/tool/cli/test/pr-merge-decision.test.ts"
      ],
      rules: { "prefer-template": "off" }
    },
    { files: ["packages/drivers/github/test/GitHubApp.test.ts"], rules: { "no-inner-declarations": "off" } },
    {
      files: ["packages/foundation/modeling/text/src/VerifiedTextAnchor.ts"],
      rules: { "no-unused-private-class-members": "off" }
    }
  ]
}

export default config
