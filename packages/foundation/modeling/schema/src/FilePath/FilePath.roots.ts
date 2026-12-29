/**
 * Internal schema module support.
 *
 * @packageDocumentation
 * @since 0.0.0
 */
import * as Eq from "effect/Equal"
import * as P from "effect/Predicate"
import * as S from "effect/Schema"

import { EndsWithSeparator } from "./FilePath.guards.ts"
import { $I, windowsDriveRootRegExp, windowsUncRootRegExp } from "./FilePath.shared.ts"

/**
 * Branded schema for Windows drive roots such as `C:` and `C:\\`.
 *
 * **Example** (Decode Windows drive root)
 *
 * ```ts
 * import { WindowsDriveRoot } from "@beep/schema/FilePath"
 * import * as S from "effect/Schema"
 *
 * const root = S.decodeUnknownSync(WindowsDriveRoot)("C:\\")
 * console.log(root)
 * ```
 *
 * @category validation
 * @since 0.0.0
 */
export const WindowsDriveRoot = S.String.check(
  S.isPattern(
    windowsDriveRootRegExp,
    $I.annote("WindowsDriveRootCheck", {
      title: "Windows Drive Root",
      description: "A Windows drive root in the form `<letter>:` with an optional trailing separator.",
      message: "Windows drive roots must look like C: or C:\\"
    })
  )
).pipe(
  S.brand("WindowsDriveRoot"),
  $I.annoteSchema("WindowsDriveRoot", {
    description: "A Windows drive root such as C: or C:\\."
  })
)

/**
 * Type for {@link WindowsDriveRoot}.
 *
 * **Example** (Type annotated drive root)
 *
 * ```ts
 * import * as S from "effect/Schema"
 * import { WindowsDriveRoot } from "@beep/schema/FilePath"
 *
 * const value: WindowsDriveRoot = S.decodeUnknownSync(WindowsDriveRoot)("C:\\")
 * console.log(value)
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export type WindowsDriveRoot = typeof WindowsDriveRoot.Type

/**
 * Branded schema for UNC roots such as `\\\\server\\share`.
 *
 * **Example** (Decode UNC root path)
 *
 * ```ts
 * import { WindowsUncRoot } from "@beep/schema/FilePath"
 * import * as S from "effect/Schema"
 *
 * const root = S.decodeUnknownSync(WindowsUncRoot)("\\\\server\\share")
 * console.log(root)
 * ```
 *
 * @category validation
 * @since 0.0.0
 */
export const WindowsUncRoot = S.String.check(
  S.isPattern(
    windowsUncRootRegExp,
    $I.annote("WindowsUncRootCheck", {
      title: "Windows UNC Root",
      description: "A UNC root in the form \\\\server\\share without a trailing separator.",
      message: "Windows UNC roots must look like \\\\server\\share"
    })
  )
).pipe(
  S.brand("WindowsUncRoot"),
  $I.annoteSchema("WindowsUncRoot", {
    description: "A Windows UNC root such as \\\\server\\share."
  })
)

/**
 * Type for {@link WindowsUncRoot}.
 *
 * **Example** (Type annotated UNC root)
 *
 * ```ts
 * import * as S from "effect/Schema"
 * import { WindowsUncRoot } from "@beep/schema/FilePath"
 *
 * const value: WindowsUncRoot = S.decodeUnknownSync(WindowsUncRoot)("\\\\server\\share")
 * console.log(value)
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export type WindowsUncRoot = typeof WindowsUncRoot.Type

const isEndsWithSeparator = S.is(EndsWithSeparator)
const isWindowsDriveRoot = S.is(WindowsDriveRoot)
const isWindowsUncRoot = S.is(WindowsUncRoot)

/**
 * Branded schema for path strings that include a non-root leaf segment.
 *
 * **Example** (Decode path with leaf)
 *
 * ```ts
 * import { HasLeafSegment } from "@beep/schema/FilePath"
 * import * as S from "effect/Schema"
 *
 * const path = S.decodeUnknownSync(HasLeafSegment)("src/index.ts")
 * console.log(path)
 * ```
 *
 * @category validation
 * @since 0.0.0
 */
export const HasLeafSegment = S.NonEmptyString.check(
  S.makeFilterGroup(
    [
      S.makeFilter(
        P.not(Eq.equals("/")),
        $I.annote("HasLeafSegmentNotPosixRootCheck", {
          title: "Has Leaf Segment Not Posix Root",
          description: "A path that is not exactly the POSIX root /.",
          message: "File paths must not be the POSIX root /"
        })
      ),
      S.makeFilter(
        P.not(isEndsWithSeparator),
        $I.annote("HasLeafSegmentNoTrailingSeparatorCheck", {
          title: "Has Leaf Segment No Trailing Separator",
          description: "A path that does not end with a trailing path separator.",
          message: "File paths must not end with a path separator"
        })
      ),
      S.makeFilter(
        P.not(isWindowsDriveRoot),
        $I.annote("HasLeafSegmentNotWindowsDriveRootCheck", {
          title: "Has Leaf Segment Not Windows Drive Root",
          description: "A path that is not only a Windows drive root.",
          message: "File paths must not be only a Windows drive root"
        })
      ),
      S.makeFilter(
        P.not(isWindowsUncRoot),
        $I.annote("HasLeafSegmentNotWindowsUncRootCheck", {
          title: "Has Leaf Segment Not Windows UNC Root",
          description: "A path that is not only a Windows UNC root.",
          message: "File paths must not be only a Windows UNC root"
        })
      )
    ],
    $I.annote("HasLeafSegmentChecks", {
      title: "Has Leaf Segment",
      description: "Checks for a path string that includes a concrete leaf segment."
    })
  )
).pipe(
  S.brand("HasLeafSegment"),
  $I.annoteSchema("HasLeafSegment", {
    description: "A non-empty path string that is not just a root and does not end with a separator."
  })
)

/**
 * Type for {@link HasLeafSegment}.
 *
 * **Example** (Type annotated leaf path)
 *
 * ```ts
 * import * as S from "effect/Schema"
 * import { HasLeafSegment } from "@beep/schema/FilePath"
 *
 * const value: HasLeafSegment = S.decodeUnknownSync(HasLeafSegment)("src/index.ts")
 * console.log(value)
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export type HasLeafSegment = typeof HasLeafSegment.Type
