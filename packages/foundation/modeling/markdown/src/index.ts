/**
 * CommonMark and GFM markdown parsing, querying and serializing for Effect.
 *
 * **Details**
 *
 * The parse surface covers CommonMark 0.31.2 and the GFM dialect (tables,
 * strikethrough, autolink literals, task-list items and footnotes; `gfm` is
 * the default dialect): {@link Markdown} (the `parseResult` primitive, the
 * `parse` Effect and the `MarkdownFromString` codec), {@link MarkdownDocument}
 * (source, tree, diagnostics, definitions), the mdast-shaped core node
 * schemas, and {@link MarkdownDiagnostic}. Frontmatter is captured raw behind
 * a parse toggle and split by {@link FrontmatterSource}. `Markdown.stringify`
 * serializes trees canonically; the document's navigation accessors
 * (headings, sections, links) serve outline and link extraction;
 * {@link MarkdownFence} lists fenced code blocks with their source spans.
 *
 * **Gotchas**
 *
 * This barrel is core-only and codec-free: it never reaches `@beep/yaml`. The
 * codec contract (`Frontmatter`) and the yaml codec (`YamlFrontmatter`) are
 * subpath-only imports.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

export {
  FrontmatterNewline,
  FrontmatterSource,
  FrontmatterSourceBlock,
  FrontmatterSourceSplit,
} from "./FrontmatterSource.ts";
export {
  Markdown,
  MarkdownDialect,
  MarkdownParseError,
  MarkdownParseOptions,
  MarkdownStringifyError,
} from "./Markdown.ts";
export { MarkdownDiagnostic, MarkdownParseErrorCode } from "./MarkdownDiagnostic.ts";
export {
  DocumentHeading,
  DocumentLink,
  DocumentSection,
  MarkdownDocument,
  SectionQueryOptions,
} from "./MarkdownDocument.ts";
export { MarkdownRange } from "./MarkdownEdit.ts";
export { CodeFence, MarkdownFence } from "./MarkdownFence.ts";
export {
  Blockquote,
  Break,
  BreakStyle,
  BulletChar,
  Code,
  Definition,
  Delete,
  Emphasis,
  EmphasisChar,
  FenceChar,
  FlowContent,
  FootnoteDefinition,
  FootnoteReference,
  Frontmatter,
  FrontmatterContent,
  FrontmatterFormat,
  Heading,
  HeadingDepth,
  HeadingStyle,
  Html,
  Image,
  ImageReference,
  InlineCode,
  Link,
  LinkReference,
  List,
  ListContent,
  ListDelimiter,
  ListItem,
  MarkdownNode,
  MarkdownNodeKind,
  Paragraph,
  PhrasingContent,
  Point,
  Position,
  ReferenceType,
  Root,
  RowContent,
  Strong,
  Table,
  TableAlign,
  TableCell,
  TableContent,
  TableRow,
  Text,
  ThematicBreak,
  ThematicBreakChar,
} from "./MarkdownNode.ts";
export { HeadingSlug, MarkdownSlug } from "./MarkdownSlug.ts";
export { MarkdownToc, TocEntry, TocOptions } from "./MarkdownToc.ts";
export type { LinkBearingNode, SectionHeadingMatch } from "./MarkdownDocument.ts";
export type {
  FlowContentEncoded,
  FrontmatterContentEncoded,
  ListContentEncoded,
  MarkdownNodeEncoded,
  MarkdownNodeOfType,
  MarkdownNodeType,
  PhrasingContentEncoded,
  RowContentEncoded,
  TableContentEncoded,
} from "./MarkdownNode.ts";
