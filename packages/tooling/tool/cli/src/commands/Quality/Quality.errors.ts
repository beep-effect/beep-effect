/**
 * Tagged errors for the Quality command suite.
 *
 * @packageDocumentation
 * @since 0.0.0
 */
import { $RepoCliId } from "@beep/identity/packages";
import { commandErrorFields, messageWithCause } from "@beep/repo-cli-kit/cli/CommandErrorFields";
import { OpaqueDefect } from "@beep/repo-cli-kit/schema/OpaqueDefect";
import { Err } from "@beep/utils";
import * as O from "@beep/utils/Option";
import { dual } from "effect/Function";
import * as P from "effect/Predicate";
import * as Runtime from "effect/Runtime";
import * as S from "effect/Schema";

const isCauseFirst = (args: IArguments): boolean => args.length >= 3 || (args.length === 2 && !P.isString(args[0]));

const $I = $RepoCliId.create("commands/Quality/Quality.errors");

type QualityScriptCommandErrorOptions =
  | undefined
  | {
      readonly command?: undefined | string;
      readonly exitCode?: undefined | number;
    };

/**
 * **Example** (Raise a changeset graph error)
 *
 * ```ts
 * import { ChangesetGraphError } from "@beep/repo-cli/commands/Quality/ChangesetGraph"
 *
 * const error = new ChangesetGraphError({
 *   message: "Changeset graph validation failed."
 * })
 * console.log(error.message)
 * ```
 *
 * @category error-handling
 * @since 0.0.0
 */
export class ChangesetGraphError extends S.TaggedError<ChangesetGraphError, { readonly brand: unique symbol }>(
  $I`ChangesetGraphError`
)(
  "ChangesetGraphError",
  {
    message: S.String,
    file: S.optionalKey(S.String),
    cause: S.optionalKey(OpaqueDefect),
  },
  $I.annoteError<ChangesetGraphError>("ChangesetGraphError", {
    description: "Failure raised while validating changeset package references.",
  })
) {
  /**
   * Construct a changeset graph error from a cause and context.
   *
   * **Gotchas**
   *
   * A two-argument call whose first argument is a string is read as
   * `(message, context)` and returns a curried constructor, not the error.
   *
   * @category constructors
   */
  static readonly new: {
    (cause: unknown, message: string, file?: string): ChangesetGraphError;
    (message: string, file?: string): (cause: unknown) => ChangesetGraphError;
  } = dual(
    isCauseFirst,
    (cause, message, file): ChangesetGraphError =>
      ChangesetGraphError.make({
        cause,
        message,
        ...O.getSomesStruct({
          file: O.fromUndefinedOr(file),
        }),
      })
  );

  static readonly mapError = Err.mapToError(this.new);
}

/**
 * **Example** (Raise a catalog usage error)
 *
 * ```ts
 * import { CatalogUsageError } from "@beep/repo-cli/commands/Quality/Quality.errors"
 *
 * const error = CatalogUsageError.make({ message: "Root catalog has unused entries." })
 * console.log(error.message)
 * ```
 *
 * @category error-handling
 * @since 0.0.0
 */
export class CatalogUsageError extends S.TaggedError<CatalogUsageError, { readonly brand: unique symbol }>(
  $I`CatalogUsageError`
)(
  "CatalogUsageError",
  {
    message: S.String,
    file: S.optionalKey(S.String),
    cause: S.optionalKey(OpaqueDefect),
  },
  $I.annoteError<CatalogUsageError>("CatalogUsageError", {
    description: "Failure raised while checking root catalog entries and overrides for consumers.",
  })
) {
  /**
   * Construct a catalog usage error from a cause and context.
   *
   * **Gotchas**
   *
   * A two-argument call whose first argument is a string is read as
   * `(message, context)` and returns a curried constructor, not the error.
   *
   * @category constructors
   */
  static readonly new: {
    (cause: unknown, message: string, file?: string): CatalogUsageError;
    (message: string, file?: string): (cause: unknown) => CatalogUsageError;
  } = dual(
    isCauseFirst,
    (cause, message, file): CatalogUsageError =>
      CatalogUsageError.make({
        cause,
        message,
        ...O.getSomesStruct({
          file: O.fromUndefinedOr(file),
        }),
      })
  );

  static readonly mapError = Err.mapToError(this.new);
}

/**
 * **Example** (Raise a changeset status error)
 *
 * ```ts
 * import { ChangesetStatusError } from "@beep/repo-cli/commands/Quality/ChangesetStatus"
 *
 * const error = new ChangesetStatusError({
 *   message: "Changeset status validation failed."
 * })
 * console.log(error.message)
 * ```
 *
 * @category error-handling
 * @since 0.0.0
 */
export class ChangesetStatusError extends S.TaggedError<ChangesetStatusError, { readonly brand: unique symbol }>(
  $I`ChangesetStatusError`
)(
  "ChangesetStatusError",
  {
    message: S.String,
    file: S.optionalKey(S.String),
    cause: S.optionalKey(OpaqueDefect),
  },
  $I.annoteError<ChangesetStatusError>("ChangesetStatusError", {
    description: "Failure raised while running the path-aware changeset status wrapper.",
  })
) {
  /**
   * Construct a changeset status error from a cause and context.
   *
   * **Gotchas**
   *
   * A two-argument call whose first argument is a string is read as
   * `(message, context)` and returns a curried constructor, not the error.
   *
   * @category constructors
   */
  static readonly new: {
    (cause: unknown, message: string, file?: string): ChangesetStatusError;
    (message: string, file?: string): (cause: unknown) => ChangesetStatusError;
  } = dual(
    isCauseFirst,
    (cause, message, file): ChangesetStatusError =>
      ChangesetStatusError.make({
        cause,
        message,
        ...O.getSomesStruct({
          file: O.fromUndefinedOr(file),
        }),
      })
  );

  static readonly mapError = Err.mapToError(this.new);
}

/**
 * **Example** (Raise a quality script command error)
 *
 * ```ts
 * import { QualityScriptCommandError } from "@beep/repo-cli/commands/Quality/Quality.command"
 * const error = new QualityScriptCommandError({ message: "failed" })
 * ```
 *
 * @category errors
 * @since 0.0.0
 */
export class QualityScriptCommandError extends S.TaggedError<
  QualityScriptCommandError,
  { readonly brand: unique symbol }
>($I`QualityScriptCommandError`)(
  "QualityScriptCommandError",
  commandErrorFields,
  $I.annoteError<QualityScriptCommandError>("QualityScriptCommandError", {
    description: "Failure raised while running a migrated repo operational command.",
  })
) {
  /** Process exit code reported when this error reaches the runtime boundary. */
  override readonly [Runtime.errorExitCode] = this.exitCode ?? 1;

  /**
   * Construct a quality script command error from a cause and options.
   *
   * **Gotchas**
   *
   * A two-argument call whose first argument is a string is read as
   * `(message, opts)` and returns a curried constructor, not the error.
   *
   * @category constructors
   */
  static readonly new: {
    (cause: unknown, message: string, opts?: QualityScriptCommandErrorOptions): QualityScriptCommandError;
    (message: string, opts?: QualityScriptCommandErrorOptions): (cause: unknown) => QualityScriptCommandError;
  } = dual(
    isCauseFirst,
    (
      cause: unknown,
      message: string,
      { command, exitCode }: QualityScriptCommandErrorOptions = {}
    ): QualityScriptCommandError =>
      QualityScriptCommandError.make({
        cause,
        message,
        ...O.getSomesStruct({
          command: O.fromUndefinedOr(command),
          exitCode: O.fromUndefinedOr(exitCode),
        }),
      })
  );

  static readonly mapError = Err.mapToError(this.new);
}

/**
 * Error raised when a quality task subprocess exits unsuccessfully.
 *
 * **Example** (Raise a quality task failed)
 *
 * ```ts
 * import { QualityTaskFailed } from "@beep/repo-cli/commands/Quality/Tasks"
 * const failure = new QualityTaskFailed({
 *   label: "lint",
 *   command: "bunx turbo run lint",
 *   exitCode: 1
 * })
 * ```
 *
 * @category error-handling
 * @since 0.0.0
 */
export class QualityTaskFailed extends S.TaggedError<QualityTaskFailed, { readonly brand: unique symbol }>(
  $I`QualityTaskFailed`
)(
  "QualityTaskFailed",
  {
    label: S.String,
    command: S.String,
    exitCode: S.Finite,
  },
  $I.annoteError<QualityTaskFailed>("QualityTaskFailed", {
    description: "A quality subprocess exited with a non-zero status code.",
  })
) {
  /** Process exit code reported when this error reaches the runtime boundary. */
  override readonly [Runtime.errorExitCode] = this.exitCode;

  /**
   * Construct a quality task failure from the subprocess result.
   *
   * @category constructors
   */
  static readonly new: {
    (exitCode: number, label: string, command: string): QualityTaskFailed;
    (label: string, command: string): (exitCode: number) => QualityTaskFailed;
  } = dual(
    3,
    (exitCode: number, label: string, command: string): QualityTaskFailed =>
      QualityTaskFailed.make({ label, command, exitCode })
  );

  static readonly mapError = Err.mapToError<QualityTaskFailed, [exitCode: number, label: string, command: string]>(
    (exitCode, label, command) => QualityTaskFailed.new(exitCode, label, command)
  );
}

/**
 * Error raised when a bounded quality task group completes with failed steps.
 *
 * **Example** (Raise a quality task group failed)
 *
 * ```ts
 * import { QualityTaskGroupFailed, QualityTaskFailed } from "@beep/repo-cli/commands/Quality/Tasks"
 * const failure = new QualityTaskGroupFailed({
 *   label: "lint:policies",
 *   exitCode: 1,
 *   failures: [
 *     new QualityTaskFailed({
 *       label: "lint:typos",
 *       command: "bunx typos",
 *       exitCode: 1
 *     })
 *   ]
 * })
 * ```
 *
 * @category error-handling
 * @since 0.0.0
 */
export class QualityTaskGroupFailed extends S.TaggedError<QualityTaskGroupFailed, { readonly brand: unique symbol }>(
  $I`QualityTaskGroupFailed`
)(
  "QualityTaskGroupFailed",
  {
    label: S.String,
    exitCode: S.Finite,
    failures: S.Array(QualityTaskFailed),
  },
  $I.annoteError<QualityTaskGroupFailed>("QualityTaskGroupFailed", {
    description: "A bounded quality task group completed with one or more failed subprocesses.",
  })
) {
  /** Process exit code reported when this error reaches the runtime boundary. */
  override readonly [Runtime.errorExitCode] = this.exitCode;

  /**
   * Construct a grouped quality task failure from failed subprocesses.
   *
   * @category constructors
   */
  static readonly new: {
    (failures: ReadonlyArray<QualityTaskFailed>, label: string, exitCode: number): QualityTaskGroupFailed;
    (label: string, exitCode: number): (failures: ReadonlyArray<QualityTaskFailed>) => QualityTaskGroupFailed;
  } = dual(
    3,
    (failures: ReadonlyArray<QualityTaskFailed>, label: string, exitCode: number): QualityTaskGroupFailed =>
      QualityTaskGroupFailed.make({ label, exitCode, failures })
  );

  static readonly mapError = Err.mapToError<
    QualityTaskGroupFailed,
    [failures: ReadonlyArray<QualityTaskFailed>, label: string, exitCode: number]
  >((failures, label, exitCode) => QualityTaskGroupFailed.new(failures, label, exitCode));
}

/**
 * Error raised when a quality task cannot resolve its required configuration.
 *
 * **Example** (Raise a quality task configuration error)
 *
 * ```ts
 * import { QualityTaskConfigurationError } from "@beep/repo-cli/commands/Quality/Tasks"
 * const error = new QualityTaskConfigurationError({
 *   message: "Could not find package.json"
 * })
 * ```
 *
 * @category error-handling
 * @since 0.0.0
 */
export class QualityTaskConfigurationError extends S.TaggedError<
  QualityTaskConfigurationError,
  { readonly brand: unique symbol }
>($I`QualityTaskConfigurationError`)(
  "QualityTaskConfigurationError",
  {
    message: S.String,
  },
  $I.annoteError<QualityTaskConfigurationError>("QualityTaskConfigurationError", {
    description: "Quality task configuration could not be resolved.",
  })
) {
  static readonly new = (message: string): QualityTaskConfigurationError =>
    QualityTaskConfigurationError.make({ message });

  static readonly mapError = Err.mapCauseError<QualityTaskConfigurationError, [message: string]>((cause, message) =>
    QualityTaskConfigurationError.new(messageWithCause(message, cause))
  );
}

/**
 * Error raised when an unexpected quality task cause reaches the command boundary.
 *
 * **Example** (Raise an unexpected quality task failure)
 *
 * ```ts
 * import { UnexpectedQualityTaskFailure } from "@beep/repo-cli/commands/Quality/Tasks"
 * const error = new UnexpectedQualityTaskFailure({
 *   message: "Unexpected quality task failure"
 * })
 * ```
 *
 * @category error-handling
 * @since 0.0.0
 */
export class UnexpectedQualityTaskFailure extends S.TaggedError<
  UnexpectedQualityTaskFailure,
  { readonly brand: unique symbol }
>($I`UnexpectedQualityTaskFailure`)(
  "UnexpectedQualityTaskFailure",
  {
    message: S.String,
  },
  $I.annoteError<UnexpectedQualityTaskFailure>("UnexpectedQualityTaskFailure", {
    description: "Unexpected quality task failure preserved for the process runtime boundary.",
  })
) {
  static readonly new = (message: string): UnexpectedQualityTaskFailure =>
    UnexpectedQualityTaskFailure.make({ message });

  static readonly mapError = Err.mapCauseError<UnexpectedQualityTaskFailure, [message: string]>((cause, message) =>
    UnexpectedQualityTaskFailure.new(messageWithCause(message, cause))
  );
}
