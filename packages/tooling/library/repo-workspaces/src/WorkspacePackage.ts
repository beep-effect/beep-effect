/**
 * The located workspace member: a package.json projection plus where it lives.
 *
 * **Details**
 *
 * Deliberately a TOLERANT projection rather than `@beep/package-json`'s
 * `Package` — that model requires a `PackageName` and a strict `SemVer`, so a
 * single member with a non-semver version would fail discovery for the whole
 * repo. `WorkspacePackage` is a *located member*, `Package` is a *decoded
 * manifest*.
 *
 * @packageDocumentation
 * @since 0.0.0
 */
import { GlobPattern } from "@beep/glob";
import { $RepoWorkspacesId } from "@beep/identity/packages";
import * as A from "effect/Array";
import * as Effect from "effect/Effect";
import * as O from "effect/Option";
import * as P from "effect/Predicate";
import * as R from "effect/Record";
import * as S from "effect/Schema";
import * as Str from "effect/String";
import { DependencyMap, mergedDependencies } from "./internal/manifestFields.ts";

const $I = $RepoWorkspacesId.create("WorkspacePackage");

const EMPTY_MANIFEST: Readonly<Record<string, unknown>> = R.fromEntries([]);

/**
 * Projects the publication settings workspace tooling uses to choose a registry,
 * visibility, directory, and dist-tag.
 *
 * **Details**
 *
 * Deliberately narrow. `@beep/package-json` models `publishConfig` as an
 * open `Record<string, unknown>` for round-trip fidelity, which preserves every
 * key but types none of them; this is the typed projection of the handful that
 * decide *where, whether and as what* a package publishes. Unknown keys are
 * ignored, not rejected.
 *
 * **Example** (Choose scoped package visibility)
 *
 * ```ts
 * import { PublishConfig } from "@beep/repo-workspaces/WorkspacePackage";
 *
 * const config = PublishConfig.make({ access: "public", tag: "next" });
 * console.log(config.access, config.tag); // public next
 * ```
 *
 * @public
 * @category schemas
 * @since 0.0.0
 */
export class PublishConfig extends S.Opaque<PublishConfig, { readonly brand: unique symbol }>()(
  S.Struct({
    /** Scoped-package visibility. Its presence overrides `private`. */
    access: S.optionalKey(S.Literals(["public", "restricted"])).pipe(
      $I.annoteKey("PublishConfig.access", {
        description: "Scoped-package visibility. Its presence overrides `private`.",
      })
    ),
    /** The registry to publish to. */
    registry: S.optionalKey(S.String).pipe(
      $I.annoteKey("PublishConfig.registry", { description: "The registry to publish to." })
    ),
    /** A subdirectory to publish instead of the package root. */
    directory: S.optionalKey(S.String).pipe(
      $I.annoteKey("PublishConfig.directory", { description: "A subdirectory to publish instead of the package root." })
    ),
    /**
     * Whether workspace links point into `directory` during local development —
     * pnpm symlinks the publish directory instead of the package root, so
     * siblings resolve the built artifact they would install from the registry.
     * Meaningful only alongside `directory`.
     */
    linkDirectory: S.optionalKey(S.Boolean).pipe(
      $I.annoteKey("PublishConfig.linkDirectory", {
        description:
          "Whether workspace links point into `directory` during local development — pnpm symlinks the publish directory instead of the package root, so siblings resolve the built artifact they would install from the registry. Meaningful only alongside `directory`.",
      })
    ),
    /** The dist-tag to publish under. */
    tag: S.optionalKey(S.String).pipe(
      $I.annoteKey("PublishConfig.tag", { description: "The dist-tag to publish under." })
    ),
  }).pipe($I.annoteSchema("PublishConfig", { description: "The `publishConfig` fields workspace tooling reads." }))
) {}

/**
 * @category type-level
 * @since 0.0.0
 */
export declare namespace PublishConfig {
  /**
   * The plain, unbranded encoded shape of a {@link PublishConfig}.
   *
   * @category type-level
   * @since 0.0.0
   */
  export type Encoded = typeof PublishConfig.Encoded;
}

/**
 * **Details**
 *
 * Produced by `WorkspaceDiscovery` for every directory the `packages:` patterns
 * enumerate. The root package is always present with `relativePath` `"."`.
 *
 * **Example** (Construct and inspect a workspace package)
 *
 * ```ts
 * import { WorkspacePackage } from "@beep/repo-workspaces/WorkspacePackage";
 *
 * const pkg = WorkspacePackage.make({
 *   name: "@my-org/utils",
 *   path: "/repo/packages/utils",
 *   packageJsonPath: "/repo/packages/utils/package.json",
 *   relativePath: "packages/utils",
 *   workspaceRoot: "/repo",
 *   version: "1.0.0",
 * });
 *
 * console.log(pkg.isRootWorkspace, pkg.unscopedName, pkg.workspaceRoot); // false utils /repo
 * ```
 *
 * @public
 * @category models
 * @since 0.0.0
 */
export class WorkspacePackage extends S.Class<WorkspacePackage, { readonly brand: unique symbol }>(
  $I`WorkspacePackage`
)(
  {
    /** The package name. */
    name: S.NonEmptyString.pipe($I.annoteKey("WorkspacePackage.name", { description: "The package name." })),
    /**
     * The raw `version` string — deliberately not semver-validated — or absent
     * when the manifest declares none.
     *
     * **Gotchas**
     *
     * pnpm accepts a version-less private package, and a private monorepo root
     * without a `version` is the ordinary shape, so discovery carries the field
     * exactly as the manifest has it: a non-empty string when present, verbatim
     * and un-validated, absent when the key is absent — never a `"0.0.0"`
     * placeholder and never a present `undefined` key. **Only ABSENCE is
     * tolerated**: a `version` that is present but not a string, or present and
     * `""`, fails discovery as `invalidShape`. A caller that needs a concrete
     * version answers the absence itself rather than inventing one.
     */
    version: S.optionalKey(S.String).pipe(
      $I.annoteKey("WorkspacePackage.version", {
        description:
          "The raw `version` string — deliberately not semver-validated — or absent when the manifest declares none.",
      })
    ),
    /** Absolute path to the package directory. */
    path: S.NonEmptyString.pipe(
      $I.annoteKey("WorkspacePackage.path", { description: "Absolute path to the package directory." })
    ),
    /** Absolute path to the package's `package.json`. */
    packageJsonPath: S.NonEmptyString.pipe(
      $I.annoteKey("WorkspacePackage.packageJsonPath", {
        description: "Absolute path to the package's `package.json`.",
      })
    ),
    /** POSIX path relative to the workspace root; `"."` for the root package. */
    relativePath: S.String.pipe(
      $I.annoteKey("WorkspacePackage.relativePath", {
        description: 'POSIX path relative to the workspace root; `"."` for the root package.',
      })
    ),
    /**
     * Absolute path to the workspace root this package was discovered under.
     *
     * **Details**
     *
     * Carried, not derived: `WorkspaceDiscovery` resolves the root before
     * enumerating, so every package arrives with it and consumers need no
     * per-package root arithmetic over `relativePath`.
     *
     * For the root package this equals `path`, and `relativePath` is `"."`.
     */
    workspaceRoot: S.NonEmptyString.pipe(
      $I.annoteKey("WorkspacePackage.workspaceRoot", {
        description: "Absolute path to the workspace root this package was discovered under.",
      })
    ),
    /** Whether the package is marked private. */
    private: S.Boolean.pipe(
      $I.annoteKey("WorkspacePackage.private", { description: "Whether the package is marked private." }),
      S.withDecodingDefaultKey(Effect.succeed(false)),
      S.withConstructorDefault(Effect.succeed(false))
    ),
    /** Production dependencies. */
    dependencies: DependencyMap.pipe(
      $I.annoteKey("WorkspacePackage.dependencies", { description: "Production dependencies." })
    ),
    /** Development dependencies. */
    devDependencies: DependencyMap.pipe(
      $I.annoteKey("WorkspacePackage.devDependencies", { description: "Development dependencies." })
    ),
    /** Peer dependencies. */
    peerDependencies: DependencyMap.pipe(
      $I.annoteKey("WorkspacePackage.peerDependencies", { description: "Peer dependencies." })
    ),
    /** Optional dependencies. */
    optionalDependencies: DependencyMap.pipe(
      $I.annoteKey("WorkspacePackage.optionalDependencies", { description: "Optional dependencies." })
    ),
    /** The `publishConfig` block, when present. */
    publishConfig: S.optionalKey(PublishConfig).pipe(
      $I.annoteKey("WorkspacePackage.publishConfig", { description: "The `publishConfig` block, when present." })
    ),
    /**
     * The package's `package.json` as read — tolerant access to every field
     * outside the typed discovery slice (`scripts`, `exports`, …) without a
     * second file read.
     *
     * **Details**
     *
     * Values are `unknown` and exactly what discovery parsed; nothing here is
     * validated beyond being a record. Defaults to `{}` for values constructed
     * or decoded without the field.
     */
    manifestRecord: S.Record(S.String, S.Unknown).pipe(
      $I.annoteKey("WorkspacePackage.manifestRecord", {
        description:
          "The package's `package.json` as read — tolerant access to every field outside the typed discovery slice (`scripts`, `exports`, …) without a second file read.",
      }),
      S.withDecodingDefaultKey(Effect.succeed(EMPTY_MANIFEST)),
      S.withConstructorDefault(Effect.succeed(EMPTY_MANIFEST))
    ),
  },
  $I.annote("WorkspacePackage", {
    description:
      "A single package inside a workspace: the discovery-relevant slice of its `package.json` plus its filesystem location.",
  })
) {
  /**
   * Whether this is the workspace root package.
   *
   * **Example** (Recognize the workspace root)
   *
   * ```ts
   * import { WorkspacePackage } from "@beep/repo-workspaces/WorkspacePackage";
   *
   * const pkg = WorkspacePackage.make({
   *   name: "@my-org/utils",
   *   path: "/repo/packages/utils",
   *   packageJsonPath: "/repo/packages/utils/package.json",
   *   relativePath: ".",
   *   workspaceRoot: "/repo",
   * });
   * console.log(pkg.isRootWorkspace); // true
   * ```
   *
   * @returns `true` when `relativePath` is `.`.
   * @category predicates
   * @since 0.0.0
   */
  get isRootWorkspace(): boolean {
    return this.relativePath === ".";
  }

  /**
   * Whether the package is publishable in principle (not marked private).
   *
   * **Example** (Inspect a private package)
   *
   * ```ts
   * import { WorkspacePackage } from "@beep/repo-workspaces/WorkspacePackage";
   *
   * const pkg = WorkspacePackage.make({
   *   name: "@my-org/utils",
   *   path: "/repo/packages/utils",
   *   packageJsonPath: "/repo/packages/utils/package.json",
   *   relativePath: "packages/utils",
   *   workspaceRoot: "/repo",
   *   private: true,
   * });
   * console.log(pkg.isPublic); // false
   * ```
   *
   * @returns `true` unless the manifest is marked private.
   * @category predicates
   * @since 0.0.0
   */
  get isPublic(): boolean {
    return !this.private;
  }

  /**
   * The npm scope (`@org`), or `Option.none()` for an unscoped name.
   *
   * **Example** (Read a scoped package name)
   *
   * ```ts
   * import { WorkspacePackage } from "@beep/repo-workspaces/WorkspacePackage";
   * import * as O from "effect/Option";
   *
   * const pkg = WorkspacePackage.make({
   *   name: "@my-org/utils",
   *   path: "/repo/packages/utils",
   *   packageJsonPath: "/repo/packages/utils/package.json",
   *   relativePath: "packages/utils",
   *   workspaceRoot: "/repo",
   * });
   * console.log(O.getOrElse(pkg.scope, () => "unscoped")); // @my-org
   * ```
   *
   * @returns The scope, or none.
   * @category getters
   * @since 0.0.0
   */
  get scope(): O.Option<string> {
    const match = /^(@[^/]+)\//.exec(this.name);
    return O.fromUndefinedOr(match?.[1]);
  }

  /**
   * The name with any scope stripped.
   *
   * **Example** (Strip a package scope)
   *
   * ```ts
   * import { WorkspacePackage } from "@beep/repo-workspaces/WorkspacePackage";
   *
   * const pkg = WorkspacePackage.make({
   *   name: "@my-org/utils",
   *   path: "/repo/packages/utils",
   *   packageJsonPath: "/repo/packages/utils/package.json",
   *   relativePath: "packages/utils",
   *   workspaceRoot: "/repo",
   * });
   * console.log(pkg.unscopedName); // utils
   * ```
   *
   * @returns The text after the scope's `/`, or the whole name when it has no scope.
   * @category getters
   * @since 0.0.0
   */
  get unscopedName(): string {
    if (!Str.startsWith("@")(this.name)) return this.name;
    return O.match(Str.indexOf("/")(this.name), {
      onNone: () => this.name,
      onSome: (slash) => Str.slice(slash + 1)(this.name),
    });
  }

  /**
   * Every dependency, merged across the four kinds.
   *
   * **Details**
   *
   * Precedence on a name declared in several kinds runs
   * `dependencies` \> `devDependencies` \> `peerDependencies` \>
   * `optionalDependencies`.
   *
   * **Example** (Observe dependency kind precedence)
   *
   * ```ts
   * import { WorkspacePackage } from "@beep/repo-workspaces/WorkspacePackage";
   *
   * const pkg = WorkspacePackage.make({
   *   name: "@my-org/utils",
   *   path: "/repo/packages/utils",
   *   packageJsonPath: "/repo/packages/utils/package.json",
   *   relativePath: "packages/utils",
   *   workspaceRoot: "/repo",
   *   dependencies: { shared: "^2.0.0" },
   *   devDependencies: { shared: "^1.0.0" },
   * });
   * console.log(pkg.allDependencies.shared); // ^2.0.0
   * ```
   *
   * @returns The merged dependencies.
   * @category getters
   * @since 0.0.0
   */
  get allDependencies(): Record<string, string> {
    return mergedDependencies(this);
  }

  /**
   * Whether `name` is a production dependency.
   *
   * **Example** (Check dependencies membership)
   *
   * ```ts
   * import { WorkspacePackage } from "@beep/repo-workspaces/WorkspacePackage";
   *
   * const pkg = WorkspacePackage.make({
   *   name: "@my-org/utils",
   *   path: "/repo/packages/utils",
   *   packageJsonPath: "/repo/packages/utils/package.json",
   *   relativePath: "packages/utils",
   *   workspaceRoot: "/repo",
   *   dependencies: { shared: "^1.0.0" },
   * });
   * console.log(pkg.hasDependency("shared"), pkg.hasDependency("missing")); // true false
   * ```
   *
   * @param name - A dependency's package name, matched exactly.
   * @returns `true` when `dependencies` declares it.
   * @category predicates
   * @since 0.0.0
   */
  hasDependency(name: string): boolean {
    return R.has(this.dependencies, name);
  }

  /**
   * Whether `name` is a development dependency.
   *
   * **Example** (Check devDependencies membership)
   *
   * ```ts
   * import { WorkspacePackage } from "@beep/repo-workspaces/WorkspacePackage";
   *
   * const pkg = WorkspacePackage.make({
   *   name: "@my-org/utils",
   *   path: "/repo/packages/utils",
   *   packageJsonPath: "/repo/packages/utils/package.json",
   *   relativePath: "packages/utils",
   *   workspaceRoot: "/repo",
   *   devDependencies: { shared: "^1.0.0" },
   * });
   * console.log(pkg.hasDevDependency("shared"), pkg.hasDevDependency("missing")); // true false
   * ```
   *
   * @param name - A dependency's package name, matched exactly.
   * @returns `true` when `devDependencies` declares it.
   * @category predicates
   * @since 0.0.0
   */
  hasDevDependency(name: string): boolean {
    return R.has(this.devDependencies, name);
  }

  /**
   * Whether `name` is a peer dependency.
   *
   * **Example** (Check peerDependencies membership)
   *
   * ```ts
   * import { WorkspacePackage } from "@beep/repo-workspaces/WorkspacePackage";
   *
   * const pkg = WorkspacePackage.make({
   *   name: "@my-org/utils",
   *   path: "/repo/packages/utils",
   *   packageJsonPath: "/repo/packages/utils/package.json",
   *   relativePath: "packages/utils",
   *   workspaceRoot: "/repo",
   *   peerDependencies: { shared: "^1.0.0" },
   * });
   * console.log(pkg.hasPeerDependency("shared"), pkg.hasPeerDependency("missing")); // true false
   * ```
   *
   * @param name - A dependency's package name, matched exactly.
   * @returns `true` when `peerDependencies` declares it.
   * @category predicates
   * @since 0.0.0
   */
  hasPeerDependency(name: string): boolean {
    return R.has(this.peerDependencies, name);
  }

  /**
   * Whether `name` is an optional dependency.
   *
   * **Example** (Check optionalDependencies membership)
   *
   * ```ts
   * import { WorkspacePackage } from "@beep/repo-workspaces/WorkspacePackage";
   *
   * const pkg = WorkspacePackage.make({
   *   name: "@my-org/utils",
   *   path: "/repo/packages/utils",
   *   packageJsonPath: "/repo/packages/utils/package.json",
   *   relativePath: "packages/utils",
   *   workspaceRoot: "/repo",
   *   optionalDependencies: { shared: "^1.0.0" },
   * });
   * console.log(pkg.hasOptionalDependency("shared"), pkg.hasOptionalDependency("missing")); // true false
   * ```
   *
   * @param name - A dependency's package name, matched exactly.
   * @returns `true` when `optionalDependencies` declares it.
   * @category predicates
   * @since 0.0.0
   */
  hasOptionalDependency(name: string): boolean {
    return R.has(this.optionalDependencies, name);
  }

  /**
   * Whether `name` appears in any of the four dependency kinds.
   *
   * **Example** (Check peerDependencies membership)
   *
   * ```ts
   * import { WorkspacePackage } from "@beep/repo-workspaces/WorkspacePackage";
   *
   * const pkg = WorkspacePackage.make({
   *   name: "@my-org/utils",
   *   path: "/repo/packages/utils",
   *   packageJsonPath: "/repo/packages/utils/package.json",
   *   relativePath: "packages/utils",
   *   workspaceRoot: "/repo",
   *   peerDependencies: { shared: "^1.0.0" },
   * });
   * console.log(pkg.hasAnyDependencyOn("shared"), pkg.hasAnyDependencyOn("missing")); // true false
   * ```
   *
   * @param name - A dependency's package name, matched exactly.
   * @returns `true` when any kind declares it.
   * @category predicates
   * @since 0.0.0
   */
  hasAnyDependencyOn(name: string): boolean {
    return (
      this.hasDependency(name) ||
      this.hasDevDependency(name) ||
      this.hasPeerDependency(name) ||
      this.hasOptionalDependency(name)
    );
  }

  /**
   * The declared specifier for `name`, searched across all four kinds.
   *
   * **Example** (Find an optional dependency specifier)
   *
   * ```ts
   * import { WorkspacePackage } from "@beep/repo-workspaces/WorkspacePackage";
   * import * as O from "effect/Option";
   *
   * const pkg = WorkspacePackage.make({
   *   name: "@my-org/utils",
   *   path: "/repo/packages/utils",
   *   packageJsonPath: "/repo/packages/utils/package.json",
   *   relativePath: "packages/utils",
   *   workspaceRoot: "/repo",
   *   optionalDependencies: { native: "^1.0.0" },
   * });
   * console.log(O.getOrElse(pkg.dependencyVersion("native"), () => "missing")); // ^1.0.0
   * ```
   *
   * @param name - A dependency's package name, matched exactly.
   * @returns The specifier, or none.
   * @category getters
   * @since 0.0.0
   */
  dependencyVersion(name: string): O.Option<string> {
    return R.get(this.dependencies, name).pipe(
      O.orElse(() => R.get(this.devDependencies, name)),
      O.orElse(() => R.get(this.peerDependencies, name)),
      O.orElse(() => R.get(this.optionalDependencies, name))
    );
  }

  /**
   * Whether any dependency name (across all four kinds) matches the glob
   * `pattern`, using `@beep/glob`.
   *
   * **Gotchas**
   *
   * A `GlobPattern` is total and free to test. A `string` is compiled on every
   * call and an **uncompilable** literal throws: a glob written into a call
   * site is developer wiring, not untrusted input, so it belongs in the defect
   * channel rather than widening the typed channel every caller must branch
   * on. Compile once with `GlobPattern.compile` and pass the result when
   * testing many packages.
   *
   * **Example** (Match a dependency name with a glob)
   *
   * ```ts
   * import { WorkspacePackage } from "@beep/repo-workspaces/WorkspacePackage";
   *
   * const pkg = WorkspacePackage.make({
   *   name: "@my-org/utils",
   *   path: "/repo/packages/utils",
   *   packageJsonPath: "/repo/packages/utils/package.json",
   *   relativePath: "packages/utils",
   *   workspaceRoot: "/repo",
   *   dependencies: { "@my-org/core": "workspace:*" },
   * });
   * console.log(pkg.matchesDependency("@my-org/*")); // true
   * ```
   *
   * @param pattern - A compiled pattern, or a source string to compile.
   * @returns `true` when some dependency name matches.
   * @category predicates
   * @since 0.0.0
   */
  matchesDependency(pattern: GlobPattern | string): boolean {
    const compiled = P.isString(pattern) ? GlobPattern.make({ source: pattern }) : pattern;
    return A.some(R.keys(this.allDependencies), (dependency) => compiled.matches(dependency));
  }
}
