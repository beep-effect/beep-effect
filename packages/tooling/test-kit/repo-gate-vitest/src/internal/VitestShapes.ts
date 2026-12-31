/**
 * Structural views of the Vitest inputs the reporter reads.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

interface VitestFrame {
  readonly column?: number | undefined
  readonly file?: string | undefined
  readonly line?: number | undefined
  readonly method?: string | undefined
}

/**
 * A serialized error: a test failure, a module or suite error, or an
 * unhandled error. `stacks` holds parsed frames or, from older callers,
 * already formatted strings.
 *
 * @category models
 */
export interface VitestError {
  readonly diff?: unknown
  readonly message?: unknown
  readonly name?: unknown
  readonly stack?: unknown
  readonly stacks?: ReadonlyArray<string | VitestFrame> | undefined
}

interface VitestAttempt {
  readonly state: string
}

interface VitestResult {
  readonly errors?: ReadonlyArray<VitestError> | undefined
  readonly state: string
}

interface VitestTestDiagnostic {
  readonly duration: number
}

/**
 * A suite: its name, state, parent and the errors its hooks threw.
 *
 * @category models
 */
export interface VitestSuite {
  errors?(): ReadonlyArray<VitestError>
  readonly name: string
  readonly parent?: VitestSuite | VitestParent | undefined
  state(): string
  readonly type: "suite"
}

interface VitestParent {
  readonly type: "module"
}

/**
 * A test case.
 *
 * @category models
 */
export interface VitestTestCase {
  attempts?(): ReadonlyArray<VitestAttempt>
  diagnostic(): VitestTestDiagnostic | undefined
  readonly fullName: string
  readonly name: string
  readonly parent?: VitestSuite | VitestParent | undefined
  result(): VitestResult | undefined
  readonly type: "test"
}

/**
 * A test module (one test file).
 *
 * @category models
 */
export interface VitestModule {
  readonly children: {
    allTests(): Iterable<VitestTestCase>
    allSuites(): Iterable<VitestSuite>
  }
  diagnostic(): { readonly duration: number } | undefined
  errors(): ReadonlyArray<VitestError>
  readonly relativeModuleId: string
  state(): string
  readonly type: "module"
}

/**
 * A line a test printed through `console`, as Vitest hands it to reporters.
 *
 * @category models
 */
export interface VitestConsoleLog {
  readonly content: string
  readonly type: "stdout" | "stderr"
}
