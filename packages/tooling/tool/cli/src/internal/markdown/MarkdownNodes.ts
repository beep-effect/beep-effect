/**
 * Reads GitHub-flavoured Markdown into nodes.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import * as A from "effect/Array"

import { fromMarkdown } from "mdast-util-from-markdown"
import { gfmFromMarkdown } from "mdast-util-gfm"
import { gfm } from "micromark-extension-gfm"

/**
 * One Markdown node at any depth.
 *
 * @category models
 */
export type MarkdownNode = ReturnType<typeof fromMarkdown>["children"][number]

/**
 * Reads the top-level blocks of a document.
 *
 * - Result — The blocks in document order.
 * - Throws when the Markdown parser fails on the document.
 *
 * **Example** (Read a heading)
 *
 * ```ts
 * import { markdownBlocks } from "@beep/repo-cli/test/SharedInternals"
 *
 * console.log(markdownBlocks("# Title")[0]?.type) // heading
 * ```
 *
 * @category utilities
 */
export const markdownBlocks = (text: string): ReadonlyArray<MarkdownNode> =>
  fromMarkdown(text, {
    extensions: [gfm()],
    mdastExtensions: [gfmFromMarkdown()]
  }).children

/**
 * Read Markdown blocks inside JSX containers without parsing conflict markers as JSX.
 *
 * **Example** (Find a fence immediately after a JSX opening tag)
 *
 * ```ts
 * import { mdxBlocks } from "@beep/repo-cli/test/SharedInternals"
 *
 * console.log(mdxBlocks("<Box>\n~~~\nquoted\n~~~\n</Box>").some((node) => node.type === "code")) // true
 * ```
 *
 * @category utilities
 */
export const mdxBlocks = (text: string): ReadonlyArray<MarkdownNode> =>
  fromMarkdown(text, {
    extensions: [gfm(), { disable: { null: ["htmlFlow"] } }],
    mdastExtensions: [gfmFromMarkdown()]
  }).children

/**
 * Lists nodes with everything inside them, each parent before its children.
 *
 * - `nodes` — The nodes to open.
 * - Result — The nodes and all their descendants.
 *
 * **Example** (Find the text in a paragraph)
 *
 * ```ts
 * import { flattenNodes, markdownBlocks } from "@beep/repo-cli/test/SharedInternals"
 *
 * console.log(flattenNodes(markdownBlocks("Hello")).map((node) => node.type)) // ["paragraph", "text"]
 * ```
 *
 * @category utilities
 */
export const flattenNodes = (nodes: ReadonlyArray<MarkdownNode>): ReadonlyArray<MarkdownNode> =>
  A.flatMap(nodes, (node) => ("children" in node ? A.prepend(flattenNodes(node.children), node) : [node]))
