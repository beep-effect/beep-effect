import { pipe } from "effect/Function"
import * as Str from "effect/String"

const isTerminator = (ch: string | undefined): boolean => ch === "\n" || ch === "\r" || ch === " " || ch === " "

const isSpace = (ch: string | undefined): boolean => ch !== undefined && /\s/.test(ch)

const terminatorsOf = (text: string) => {
  let firstTerminator = -1
  let lastTerminator = -1
  for (let i = 0; i < text.length; i++) {
    if (!isTerminator(text[i])) continue
    if (firstTerminator === -1) firstTerminator = i
    lastTerminator = i
  }
  return { firstTerminator, lastTerminator }
}

const spaceEnd = (text: string, start: number): number => {
  let end = start
  while (isSpace(text[end])) end++
  return end
}

const isLocationStart = (text: string, at: number, lastTerminator: number): boolean =>
  text[at] === "(" && at <= text.length - 2 && lastTerminator < at

const terminatorBefore = (first: number, at: number): boolean => first !== -1 && first < at

const wrappedFrame = (text: string): { readonly fn: string; readonly location: string } | undefined => {
  if (!Str.endsWith(")")(text)) return undefined
  const { firstTerminator, lastTerminator } = terminatorsOf(text)
  let i = 0
  while (i < text.length) {
    if (!isSpace(text[i])) {
      i++
      continue
    }
    if (terminatorBefore(firstTerminator, i)) return undefined
    const j = spaceEnd(text, i)
    if (isLocationStart(text, j, lastTerminator)) {
      return { fn: Str.slice(0, i)(text), location: Str.slice(j + 1, -1)(text) }
    }
    i = j
  }
  return undefined
}

/**
 * A frame's text without `at `, and its location: the part in parentheses, or the whole text when there are none.
 *
 * **Example** (Extract a stack frame location)
 *
 * ```ts import.meta.vitest name="Extract a stack frame location"
 * import { splitFrame } from "./splitFrame.ts"
 * const frame = splitFrame("  at main (src/main.ts:4:2)  ")
 * frame.fn // => "main"
 * frame.location // => "src/main.ts:4:2"
 * ```
 *
 * @category parsing
 */
export const splitFrame = (raw: string): { readonly text: string; readonly fn?: string; readonly location: string } => {
  const text = pipe(raw, Str.trim, Str.replace(/^at\s+/, ""))
  const wrapped = wrappedFrame(text)
  return {
    text,
    ...(wrapped === undefined || wrapped.fn === "" ? {} : { fn: wrapped.fn }),
    location: wrapped === undefined ? text : wrapped.location
  }
}
