/**
 * Shared ts-morph project factories for repo-cli scanners.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import * as A from "effect/Array"

import type { CompilerOptions } from "ts-morph"
import { Project, getCompilerOptionsFromTsConfig } from "ts-morph"

type RepoTsMorphProjectInput = {
  readonly tsConfigFilePath: string
  readonly sourceFileGlobs: ReadonlyArray<string>
}

/**
 * Create a semantic ts-morph project and load the requested source globs.
 *
 * **Gotchas**
 *
 * Only compiler options are read from the tsconfig: its `include` and `files`
 * entries are ignored and only the `sourceFileGlobs` matches are loaded. No
 * parent directory of a matched file is registered with the project.
 *
 * - `input` — The tsconfig path and the source globs to load.
 * - Result — A ts-morph project with the matching files added.
 *
 * **Example** (Load project from source globs)
 *
 * ```ts
 * import { createRepoTsMorphProject } from "@beep/repo-cli-kit/tsmorph/ProjectFactory"
 *
 * const project = createRepoTsMorphProject({
 *   tsConfigFilePath: "tsconfig.json",
 *   sourceFileGlobs: ["packages/tooling/tool/cli/src/index.ts"]
 * })
 * console.log(project.getSourceFiles().length >= 0)
 * ```
 *
 * @category factories
 */
export const createRepoTsMorphProject = (input: RepoTsMorphProjectInput): Project => {
  const project = new Project()
  const fileSystem = project.getFileSystem()
  const readDirSync = fileSystem.readDirSync

  fileSystem.readDirSync = A.empty
  const { options } = getCompilerOptionsFromTsConfig(input.tsConfigFilePath, { fileSystem })
  fileSystem.readDirSync = readDirSync
  project.compilerOptions.set(options)

  for (const filePath of fileSystem.globSync(input.sourceFileGlobs)) {
    project.addSourceFileAtPathIfExists(filePath)
  }

  return project
}

/**
 * Create an in-memory ts-morph project for single-source fixtures.
 *
 * **Details**
 *
 * Pass `compilerOptions` to change the program, for example `{ noResolve: true }` when a scanner
 * reads only the declarations of the files it added and must not load their imports.
 *
 * - `options` — Optional compiler options for the project's program; omitted means the defaults.
 * - Result — An empty ts-morph project; fixtures are added with `createSourceFile`.
 *
 * **Example** (Build in-memory fixture project)
 *
 * ```ts
 * import { createInMemoryTsMorphProject } from "@beep/repo-cli-kit/tsmorph/ProjectFactory"
 *
 * const project = createInMemoryTsMorphProject()
 * project.createSourceFile("fixture.ts", "export const value = 1")
 * console.log(project.getSourceFileOrThrow("fixture.ts").getBaseName())
 * ```
 *
 * @category factories
 */
export const createInMemoryTsMorphProject = (options?: { readonly compilerOptions?: CompilerOptions }): Project =>
  new Project({
    skipAddingFilesFromTsConfig: true,
    ...(options?.compilerOptions === undefined ? {} : { compilerOptions: options.compilerOptions })
  })
