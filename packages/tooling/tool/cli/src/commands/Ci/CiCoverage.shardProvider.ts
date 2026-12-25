/**
 * Vitest coverage provider module for one shard of a package's test files.
 *
 * @internal
 * @packageDocumentation
 * @since 0.0.0
 */

import v8CoverageModule from "@vitest/coverage-v8";
import { V8CoverageProvider } from "@vitest/coverage-v8/dist/provider.js";
import * as A from "effect/Array";
import * as Hash from "effect/Hash";
import * as Str from "effect/String";
import type { CoverageProviderModule } from "vitest/node";

/**
 * V8 provider that reports every source its shard loaded and only its share of the others.
 *
 * **Details**
 *
 * Vitest reports a zero for each configured source no test loaded, and pays a
 * transform for each. Unsharded runs keep that behavior. A shard keeps the
 * sources whose path hash falls on its index, so the shards of one package
 * together report every source. The artifact collector checks that they do.
 *
 * **Example** (Construct the provider)
 *
 * ```ts import.meta.vitest name="Construct the provider"
 * import { ShardCoverageProvider } from "@beep/repo-cli/commands/Ci/CiCoverage.shardProvider"
 *
 * new ShardCoverageProvider().name // => "v8"
 * ```
 *
 * @internal
 * @category adapters
 * @since 0.0.0
 */
// decision: coverage-shard-splits-unloaded-sources
export class ShardCoverageProvider extends V8CoverageProvider {
  /**
   * List the sources without test coverage that this shard reports as zero.
   *
   * **Example** (Name the inherited hook)
   *
   * ```ts import.meta.vitest name="Name the inherited hook"
   * import { ShardCoverageProvider } from "@beep/repo-cli/commands/Ci/CiCoverage.shardProvider"
   *
   * typeof new ShardCoverageProvider().getUntestedFiles // => "function"
   * ```
   *
   * @param testedFiles - Absolute paths of the sources the shard's tests loaded.
   * @returns The absolute paths of the other configured sources in this shard's share.
   * @category adapters
   * @since 0.0.0
   */
  override getUntestedFiles(testedFiles: Array<string>): Promise<Array<string>> {
    const { root, shard } = this.ctx.config;
    return super
      .getUntestedFiles(testedFiles)
      .then((files) =>
        shard === undefined
          ? files
          : A.filter(
              files,
              (file) => Math.abs(Hash.string(Str.replace(root, "")(file))) % shard.count === shard.index - 1
            )
      );
  }
}

/**
 * Module Vitest loads through `coverage.customProviderModule`.
 *
 * **Gotchas**
 *
 * Vitest evaluates this module again whenever it resets a worker's modules,
 * which it does between starting and taking the coverage of an isolated file.
 * The inspector session therefore has to stay in the V8 module, which Node
 * keeps loaded, and never in this object.
 *
 * **Example** (Read the provider name)
 *
 * ```ts import.meta.vitest name="Read the provider name"
 * import shardCoverageModule from "@beep/repo-cli/commands/Ci/CiCoverage.shardProvider"
 *
 * const provider = await shardCoverageModule.getProvider()
 * provider.name // => "v8"
 * ```
 *
 * @internal
 * @category adapters
 * @since 0.0.0
 */
const shardCoverageModule: CoverageProviderModule = {
  startCoverage: (options) => v8CoverageModule.startCoverage?.(options),
  takeCoverage: (options) => v8CoverageModule.takeCoverage?.(options),
  stopCoverage: (options) => v8CoverageModule.stopCoverage?.(options),
  getProvider: () => new ShardCoverageProvider(),
};

export default shardCoverageModule;
