/**
 * Reads GitHub-flavoured Markdown into nodes.
 *
 * @internal
 * @packageDocumentation
 * @since 0.0.0
 */

import * as A from "effect/Array";
import { fromMarkdown } from "mdast-util-from-markdown";
import { gfmFromMarkdown } from "mdast-util-gfm";
import { gfm } from "micromark-extension-gfm";

/**
 * One Markdown node at any depth.
 *
 * @internal
 * @category models
 * @since 0.0.0
 */
export type MarkdownNode = ReturnType<typeof fromMarkdown>["children"][number];

/**
 * Reads the top-level blocks of a document.
 *
 * **Example** (Read a heading)
 *
 * ```ts
 * import { markdownBlocks } from "@beep/repo-cli/test/SharedInternals"
 *
 * console.log(markdownBlocks("# Title")[0]?.type) // heading
 * ```
 *
 * @param text - The Markdown text.
 * @returns The blocks in document order.
 * @throws When the Markdown parser fails on the document.
 * @internal
 * @category utilities
 * @since 0.0.0
 */
export const markdownBlocks = (text: string): ReadonlyArray<MarkdownNode> =>
  fromMarkdown(text, { extensions: [gfm()], mdastExtensions: [gfmFromMarkdown()] }).children;

/**
 * Lists nodes with everything inside them, each parent before its children.
 *
 * **Example** (Find the text in a paragraph)
 *
 * ```ts
 * import { flattenNodes, markdownBlocks } from "@beep/repo-cli/test/SharedInternals"
 *
 * console.log(flattenNodes(markdownBlocks("Hello")).map((node) => node.type)) // ["paragraph", "text"]
 * ```
 *
 * @param nodes - The nodes to open.
 * @returns The nodes and all their descendants.
 * @internal
 * @category utilities
 * @since 0.0.0
 */
export const flattenNodes = (nodes: ReadonlyArray<MarkdownNode>): ReadonlyArray<MarkdownNode> =>
  A.flatMap(nodes, (node) => ("children" in node ? A.prepend(flattenNodes(node.children), node) : [node]));
