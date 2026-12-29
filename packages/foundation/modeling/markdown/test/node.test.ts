import { $MarkdownId } from "@beep/identity/packages";
import * as Mdx from "@beep/markdown/internal/nodes";
import * as Node from "@beep/markdown/MarkdownNode";
import {
  Blockquote,
  Break,
  Code,
  Definition,
  Delete,
  Emphasis,
  FootnoteDefinition,
  FootnoteReference,
  Heading,
  Html,
  Image,
  ImageReference,
  InlineCode,
  Link,
  LinkReference,
  List,
  ListItem,
  Paragraph,
  Point,
  Position,
  Root,
  Strong,
  Table,
  TableCell,
  TableRow,
  Text,
  ThematicBreak,
} from "@beep/markdown/MarkdownNode";
import { fcRuns } from "@beep/test-runner/FastCheckRuns";
import { assert, describe, it } from "@effect/vitest";
import * as Arbitrary from "effect/Arbitrary";
import * as A from "effect/Array";
import * as Effect from "effect/Effect";
import * as P from "effect/Predicate";
import * as R from "effect/Record";
import * as Result from "effect/Result";
import * as S from "effect/Schema";

const throwawaySpan = (startOffset = 0, endOffset = 0): Position =>
  Position.make({
    start: Point.make({ line: 1, column: 1, offset: startOffset }),
    end: Point.make({ line: 1, column: 1 + endOffset - startOffset, offset: endOffset }),
  });

const rawSpan = (startOffset = 0, endOffset = 0) => ({
  start: { line: 1, column: 1, offset: startOffset },
  end: { line: 1, column: 1 + endOffset - startOffset, offset: endOffset },
});

describe("MarkdownNode", () => {
  describe("schema metadata and named literal domains", () => {
    it("names all suspended content categories through IdentityComposer", () => {
      const identity = $MarkdownId.create("MarkdownNode");
      for (const [schema, name] of [
        [Node.PhrasingContent, "PhrasingContent"],
        [Node.FlowContent, "FlowContent"],
        [Node.ListContent, "ListContent"],
        [Node.RowContent, "RowContent"],
        [Node.TableContent, "TableContent"],
        [Node.FrontmatterContent, "FrontmatterContent"],
        [Node.MarkdownNode, "MarkdownNode"],
      ] as const) {
        assert.strictEqual(schema.ast.annotations?.identifier, identity.make(name));
        assert.isString(schema.ast.annotations?.description);
        assert.isNotEmpty(schema.ast.annotations?.description);
      }
    });

    it("describes MDX keys without changing their encoded shapes", () => {
      for (const schema of [Mdx.MdxJsxAttribute, Mdx.MdxJsxFlowElement, Mdx.MdxJsxTextElement]) {
        const fields: Readonly<Record<string, S.Top>> = schema.fields;
        for (const field of R.values(fields)) {
          assert.isString(field.ast.context?.annotations?.description);
          assert.isNotEmpty(field.ast.context?.annotations?.description);
        }
      }
      const position = rawSpan();
      const attribute = { type: "mdxJsxAttribute", name: "disabled", value: null, position } as const;
      const flow = {
        type: "mdxJsxFlowElement",
        name: "Panel",
        attributes: [attribute],
        children: [],
        position,
      } as const;
      const text = { type: "mdxJsxTextElement", name: null, attributes: [], children: [], position } as const;
      const decodedAttribute = Result.getOrThrow(S.decodeResult(Mdx.MdxJsxAttribute)(attribute));
      const decodedFlow = Result.getOrThrow(S.decodeResult(Mdx.MdxJsxFlowElement)(flow));
      const decodedText = Result.getOrThrow(S.decodeResult(Mdx.MdxJsxTextElement)(text));
      assert.deepStrictEqual(Result.getOrThrow(S.encodeResult(Mdx.MdxJsxAttribute)(decodedAttribute)), attribute);
      assert.deepStrictEqual(Result.getOrThrow(S.encodeResult(Mdx.MdxJsxFlowElement)(decodedFlow)), flow);
      assert.deepStrictEqual(Result.getOrThrow(S.encodeResult(Mdx.MdxJsxTextElement)(decodedText)), text);
    });

    it("preserves named literal members, identities and keyed helper APIs", () => {
      const identity = $MarkdownId.create("MarkdownNode");
      for (const [schema, name, members] of [
        [Node.ReferenceType, "ReferenceType", ["shortcut", "collapsed", "full"]],
        [Node.HeadingStyle, "HeadingStyle", ["atx", "setext"]],
        [Node.BreakStyle, "BreakStyle", ["backslash", "spaces"]],
        [Node.FenceChar, "FenceChar", ["`", "~"]],
        [Node.BulletChar, "BulletChar", ["-", "*", "+"]],
        [Node.ListDelimiter, "ListDelimiter", [".", ")"]],
        [Node.ThematicBreakChar, "ThematicBreakChar", ["-", "_", "*"]],
        [Node.EmphasisChar, "EmphasisChar", ["*", "_"]],
        [Node.HeadingDepth, "HeadingDepth", [1, 2, 3, 4, 5, 6]],
        [Node.TableAlign, "TableAlign", ["left", "right", "center"]],
        [Node.FrontmatterFormat, "FrontmatterFormat", ["yaml", "toml", "json"]],
      ] as const) {
        assert.deepStrictEqual(schema.literals, members);
        const enumeration: Readonly<Record<string, string | number>> = schema.Enum;
        assert.deepStrictEqual(R.values(enumeration), [...members]);
        assert.strictEqual(schema.ast.annotations?.identifier, identity.make(name));
        assert.isFunction(schema.match);
        const guards: Readonly<Record<string, (input: unknown) => boolean>> = schema.is;
        for (const guard of R.values(guards)) {
          const literals: ReadonlyArray<string | number> = schema.literals;
          assert.strictEqual(A.filter(literals, (value) => guard(value)).length, 1);
          assert.isFalse(guard("invalid"));
        }
      }
      assert.strictEqual(
        Node.ReferenceType.match("full", {
          shortcut: () => "inferred",
          collapsed: () => "inferred",
          full: () => "explicit",
        }),
        "explicit"
      );
      assert.isTrue(Node.HeadingDepth.is.number6(6));
      assert.isFalse(Node.HeadingDepth.is.number6(7));
    });
  });

  describe("construction", () => {
    it("builds a document tree with X.make, filling `type` from the tag default", () => {
      const document = Root.make({
        children: [
          Heading.make({
            depth: 1,
            children: [Text.make({ value: "Title", position: throwawaySpan(2, 7) })],
            position: throwawaySpan(0, 7),
            headingStyle: "atx",
          }),
          Paragraph.make({
            children: [
              Text.make({ value: "hello ", position: throwawaySpan(9, 15) }),
              Emphasis.make({
                children: [Text.make({ value: "world", position: throwawaySpan(16, 21) })],
                position: throwawaySpan(15, 22),
                markerChar: "*",
              }),
            ],
            position: throwawaySpan(9, 22),
          }),
        ],
        position: throwawaySpan(0, 22),
      });

      assert.strictEqual(document.type, "root");
      assert.strictEqual(document.children.length, 2);

      const [heading, paragraph] = document.children;
      assert.strictEqual(heading?.type, "heading");
      assert.strictEqual(paragraph?.type, "paragraph");
    });

    it("omits an absent optionalKey field rather than storing undefined", () => {
      const indented = Code.make({ value: "x = 1", position: throwawaySpan(0, 5) });
      const fenced = Code.make({ value: "x = 1", position: throwawaySpan(0, 13), fenceChar: "`", fenceLength: 3 });

      assert.isFalse(P.hasProperty(indented, "fenceChar"));
      assert.isFalse(P.hasProperty(indented, "lang"));
      assert.strictEqual(fenced.fenceChar, "`");
      assert.strictEqual(fenced.fenceLength, 3);
    });

    it("keeps every node's position on the instance", () => {
      const text = Text.make({ value: "a", position: throwawaySpan(3, 4) });
      assert.strictEqual(text.position.start.offset, 3);
      assert.strictEqual(text.position.end.offset, 4);
    });

    it("copies constructed children through `make`, keeping them deep-equal", () => {
      const text = Text.make({ value: "x", position: throwawaySpan(0, 1) });
      const cell = TableCell.make({ children: [text], position: throwawaySpan(0, 1) });
      assert.notStrictEqual(
        cell.children[0],
        text,
        "make validates and copies nested data, through a plain node-typed field and a category union (RowContent, TableContent, ListContent) alike"
      );
      assert.deepStrictEqual(cell.children[0], text);

      const row = TableRow.make({ children: [cell], position: throwawaySpan(0, 1) });
      assert.notStrictEqual(row.children[0], cell);
      assert.deepStrictEqual(row.children[0], cell);

      const table = Table.make({ children: [row], position: throwawaySpan(0, 1) });
      assert.notStrictEqual(table.children[0], row);
      assert.deepStrictEqual(table.children[0], row);

      const item = ListItem.make({ children: [], position: throwawaySpan(0, 1) });
      const list = List.make({ children: [item], position: throwawaySpan(0, 1) });
      assert.notStrictEqual(list.children[0], item);
      assert.deepStrictEqual(list.children[0], item);
    });
  });

  describe("structural equality", () => {
    it("treats two identically-shaped trees as equal", () => {
      const build = (): Root =>
        Root.make({
          children: [
            Blockquote.make({
              children: [
                Paragraph.make({
                  children: [Text.make({ value: "quoted", position: throwawaySpan(2, 8) })],
                  position: throwawaySpan(2, 8),
                }),
              ],
              position: throwawaySpan(0, 8),
            }),
          ],
          position: throwawaySpan(0, 8),
        });

      assert.deepStrictEqual(build(), build());
    });

    it("distinguishes trees differing only in a fidelity extra", () => {
      const withMarker = ThematicBreak.make({ position: throwawaySpan(0, 3), markerChar: "-" });
      const withoutMarker = ThematicBreak.make({ position: throwawaySpan(0, 3) });

      assert.notDeepEqual(withMarker, withoutMarker);
    });
  });

  describe("mdast type literals", () => {
    it("spells every node type exactly as mdast does", () => {
      const p = throwawaySpan(0, 0);
      const types = [
        Root.make({ children: [], position: p }).type,
        Paragraph.make({ children: [], position: p }).type,
        Heading.make({ depth: 1, children: [], position: p }).type,
        ThematicBreak.make({ position: p }).type,
        Blockquote.make({ children: [], position: p }).type,
        List.make({ children: [], position: p }).type,
        ListItem.make({ children: [], position: p }).type,
        Code.make({ value: "", position: p }).type,
        Html.make({ value: "", position: p }).type,
        Definition.make({ identifier: "a", url: "/a", position: p }).type,
        Text.make({ value: "", position: p }).type,
        Emphasis.make({ children: [], position: p }).type,
        Strong.make({ children: [], position: p }).type,
        InlineCode.make({ value: "", position: p }).type,
        Break.make({ position: p }).type,
        Link.make({ url: "/a", children: [], position: p }).type,
        Image.make({ url: "/a", position: p }).type,
        LinkReference.make({ identifier: "a", referenceType: "shortcut", children: [], position: p }).type,
        ImageReference.make({ identifier: "a", referenceType: "full", position: p }).type,
      ];

      assert.deepStrictEqual(types, [
        "root",
        "paragraph",
        "heading",
        "thematicBreak",
        "blockquote",
        "list",
        "listItem",
        "code",
        "html",
        "definition",
        "text",
        "emphasis",
        "strong",
        "inlineCode",
        "break",
        "link",
        "image",
        "linkReference",
        "imageReference",
      ]);
      assert.strictEqual(types.length, 19);
    });
  });

  describe("decoding", () => {
    const decodeRoot = (input: unknown) => Result.getOrThrow(S.decodeUnknownResult(Root)(input));

    it("decodes a plain-object tree covering every node type", () => {
      const tree = {
        type: "root",
        position: rawSpan(0, 100),
        children: [
          { type: "thematicBreak", position: rawSpan(0, 3), markerChar: "-" },
          {
            type: "heading",
            depth: 2,
            position: rawSpan(3, 10),
            headingStyle: "setext",
            children: [{ type: "text", value: "T", position: rawSpan(3, 4) }],
          },
          {
            type: "code",
            value: "x",
            lang: "ts",
            meta: "twoslash",
            fenceChar: "~",
            fenceLength: 3,
            position: rawSpan(10, 20),
          },
          { type: "html", value: "<hr>", position: rawSpan(20, 24) },
          { type: "definition", identifier: "ref", label: "Ref", url: "/u", title: "T", position: rawSpan(24, 40) },
          {
            type: "list",
            ordered: true,
            start: 3,
            spread: false,
            bulletChar: "-",
            delimiter: ")",
            position: rawSpan(40, 60),
            children: [
              {
                type: "listItem",
                spread: false,
                position: rawSpan(40, 60),
                children: [
                  {
                    type: "blockquote",
                    position: rawSpan(42, 58),
                    children: [
                      {
                        type: "paragraph",
                        position: rawSpan(44, 58),
                        children: [
                          { type: "text", value: "a", position: rawSpan(44, 45) },
                          { type: "break", breakStyle: "spaces", position: rawSpan(45, 47) },
                          { type: "inlineCode", value: "c", position: rawSpan(47, 50) },
                          {
                            type: "emphasis",
                            markerChar: "_",
                            position: rawSpan(50, 53),
                            children: [{ type: "text", value: "e", position: rawSpan(51, 52) }],
                          },
                          {
                            type: "strong",
                            markerChar: "*",
                            position: rawSpan(53, 58),
                            children: [{ type: "text", value: "s", position: rawSpan(55, 56) }],
                          },
                        ],
                      },
                    ],
                  },
                ],
              },
            ],
          },
          {
            type: "paragraph",
            position: rawSpan(60, 100),
            children: [
              {
                type: "link",
                url: "/l",
                title: "lt",
                position: rawSpan(60, 70),
                children: [{ type: "text", value: "l", position: rawSpan(61, 62) }],
              },
              { type: "image", url: "/i", title: "it", alt: "ia", position: rawSpan(70, 80) },
              {
                type: "linkReference",
                identifier: "ref",
                label: "Ref",
                referenceType: "full",
                position: rawSpan(80, 90),
                children: [{ type: "text", value: "r", position: rawSpan(81, 82) }],
              },
              {
                type: "imageReference",
                identifier: "ref",
                referenceType: "collapsed",
                alt: "ra",
                position: rawSpan(90, 100),
              },
            ],
          },
        ],
      };

      const decoded = decodeRoot(tree);

      assert(S.is(Root)(decoded));
      assert.strictEqual(decoded.children.length, 7);

      const list = decoded.children[5];
      assert.strictEqual(list?.type, "list");
      assert(S.is(List)(list));
      assert.strictEqual(list.start, 3);
      assert.strictEqual(list.ordered, true);

      const item = list.children[0];
      assert(S.is(ListItem)(item));
      const quote = item?.children[0];
      assert(S.is(Blockquote)(quote));
    });

    it("round-trips a decoded tree back through encode", () => {
      const tree = {
        type: "root",
        position: rawSpan(0, 5),
        children: [
          {
            type: "paragraph",
            position: rawSpan(0, 5),
            children: [{ type: "text", value: "hello", position: rawSpan(0, 5) }],
          },
        ],
      };

      const decoded = decodeRoot(tree);
      const encoded = Result.getOrThrow(S.encodeUnknownResult(Root)(decoded));

      assert.deepStrictEqual<unknown>(
        encoded,
        tree,
        "compared as plain JSON: the encoded side is typed against Root's literal type fields, which the untyped fixture widens to string"
      );
    });

    it("rejects a node whose type is not an mdast name", () => {
      assert.throws(() =>
        decodeRoot({
          type: "root",
          position: rawSpan(0, 1),
          children: [{ type: "footnoteDefinition", position: rawSpan(0, 1), children: [] }],
        })
      );
    });

    it("rejects a heading depth outside 1 to 6", () => {
      assert.throws(() =>
        decodeRoot({
          type: "root",
          position: rawSpan(0, 1),
          children: [{ type: "heading", depth: 7, position: rawSpan(0, 1), children: [] }],
        })
      );
    });

    it("rejects a node missing its position", () => {
      assert.throws(() =>
        decodeRoot({
          type: "root",
          position: rawSpan(0, 1),
          children: [{ type: "paragraph", children: [] }],
        })
      );
    });

    it("decodes a 40-deep nest of blockquotes, proving suspend recursion", () => {
      let node: Record<string, unknown> = {
        type: "paragraph",
        position: rawSpan(40, 41),
        children: [{ type: "text", value: "deep", position: rawSpan(40, 41) }],
      };
      for (let depth = 0; depth < 40; depth += 1) {
        node = { type: "blockquote", position: rawSpan(39 - depth, 42 + depth), children: [node] };
      }

      const decoded = decodeRoot({ type: "root", position: rawSpan(0, 100), children: [node] });

      let cursor: unknown = decoded.children[0];
      let seen = 0;
      while (S.is(Blockquote)(cursor)) {
        seen += 1;
        cursor = cursor.children[0];
      }

      assert.strictEqual(seen, 40);
      assert(S.is(Paragraph)(cursor));
    });
  });

  describe("GFM extensions", () => {
    describe("construction", () => {
      it("builds a table with X.make", () => {
        const table = Table.make({
          align: ["left", null, "right"],
          children: [
            TableRow.make({
              children: [
                TableCell.make({
                  children: [Text.make({ value: "a", position: throwawaySpan(0, 1) })],
                  position: throwawaySpan(0, 1),
                }),
                TableCell.make({
                  children: [Text.make({ value: "b", position: throwawaySpan(2, 3) })],
                  position: throwawaySpan(2, 3),
                }),
                TableCell.make({
                  children: [Text.make({ value: "c", position: throwawaySpan(4, 5) })],
                  position: throwawaySpan(4, 5),
                }),
              ],
              position: throwawaySpan(0, 5),
            }),
          ],
          position: throwawaySpan(0, 5),
        });

        assert.strictEqual(table.type, "table");
        assert.deepStrictEqual(table.align, ["left", null, "right"]);
        assert.strictEqual(table.children[0]?.type, "tableRow");
        assert.strictEqual(table.children[0]?.children[0]?.type, "tableCell");
      });

      it("builds a delete node with X.make", () => {
        const strikethrough = Delete.make({
          children: [Text.make({ value: "gone", position: throwawaySpan(2, 6) })],
          position: throwawaySpan(0, 8),
        });

        assert.strictEqual(strikethrough.type, "delete");
        assert.strictEqual(strikethrough.children[0]?.type, "text");
      });

      it("builds a footnote definition and a resolving reference with X.make", () => {
        const definition = FootnoteDefinition.make({
          identifier: "alpha",
          label: "alpha",
          children: [
            Paragraph.make({
              children: [Text.make({ value: "bravo", position: throwawaySpan(0, 5) })],
              position: throwawaySpan(0, 5),
            }),
          ],
          position: throwawaySpan(0, 5),
        });
        const reference = FootnoteReference.make({
          identifier: "alpha",
          label: "alpha",
          position: throwawaySpan(10, 17),
        });

        assert.strictEqual(definition.type, "footnoteDefinition");
        assert.strictEqual(reference.type, "footnoteReference");
        assert.strictEqual(definition.identifier, reference.identifier);
      });

      it("sets checked on a task-list item", () => {
        const done = ListItem.make({ checked: true, children: [], position: throwawaySpan(0, 5) });
        const notDone = ListItem.make({ checked: false, children: [], position: throwawaySpan(0, 5) });
        const notATask = ListItem.make({ children: [], position: throwawaySpan(0, 5) });

        assert.strictEqual(done.checked, true);
        assert.strictEqual(notDone.checked, false);
        assert.isUndefined(notATask.checked);
      });
    });

    describe("absent optionalKey fields", () => {
      it("omits checked on a non-task list item rather than storing undefined", () => {
        const item = ListItem.make({ children: [], position: throwawaySpan(0, 1) });
        assert.isFalse(P.hasProperty(item, "checked"));
      });

      it("omits align on a table with no declared alignment rather than storing undefined", () => {
        const table = Table.make({ children: [], position: throwawaySpan(0, 1) });
        assert.isFalse(P.hasProperty(table, "align"));
      });

      it("omits label on a footnote definition and reference rather than storing undefined", () => {
        const definition = FootnoteDefinition.make({ identifier: "a", children: [], position: throwawaySpan(0, 1) });
        const reference = FootnoteReference.make({ identifier: "a", position: throwawaySpan(0, 1) });
        assert.isFalse(P.hasProperty(definition, "label"));
        assert.isFalse(P.hasProperty(reference, "label"));
      });
    });

    describe("structural equality", () => {
      it("treats two identically-shaped GFM trees as equal", () => {
        const build = (): Root =>
          Root.make({
            children: [
              Table.make({
                align: ["left"],
                children: [
                  TableRow.make({
                    children: [
                      TableCell.make({
                        children: [Text.make({ value: "h", position: throwawaySpan(0, 1) })],
                        position: throwawaySpan(0, 1),
                      }),
                    ],
                    position: throwawaySpan(0, 1),
                  }),
                ],
                position: throwawaySpan(0, 1),
              }),
            ],
            position: throwawaySpan(0, 1),
          });

        assert.deepStrictEqual(build(), build());
      });

      it("distinguishes list items differing only in checked", () => {
        const done = ListItem.make({ checked: true, children: [], position: throwawaySpan(0, 1) });
        const notATask = ListItem.make({ children: [], position: throwawaySpan(0, 1) });

        assert.notDeepEqual(done, notATask);
      });
    });

    describe("mdast type literals", () => {
      it("spells every GFM node type exactly as mdast does", () => {
        const p = throwawaySpan(0, 0);
        const types = [
          Delete.make({ children: [], position: p }).type,
          FootnoteDefinition.make({ identifier: "a", children: [], position: p }).type,
          FootnoteReference.make({ identifier: "a", position: p }).type,
          Table.make({ children: [], position: p }).type,
          TableRow.make({ children: [], position: p }).type,
          TableCell.make({ children: [], position: p }).type,
        ];

        assert.deepStrictEqual(types, [
          "delete",
          "footnoteDefinition",
          "footnoteReference",
          "table",
          "tableRow",
          "tableCell",
        ]);
      });
    });

    describe("decoding", () => {
      const decodeRoot = (input: unknown) => Result.getOrThrow(S.decodeUnknownResult(Root)(input));

      it("decodes a plain-object tree through the GFM-widened flow and phrasing unions", () => {
        const tree = {
          type: "root",
          position: rawSpan(0, 60),
          children: [
            {
              type: "paragraph",
              position: rawSpan(0, 10),
              children: [
                {
                  type: "delete",
                  position: rawSpan(0, 6),
                  children: [{ type: "text", value: "gone", position: rawSpan(1, 5) }],
                },
                { type: "footnoteReference", identifier: "note", label: "note", position: rawSpan(6, 10) },
              ],
            },
            {
              type: "list",
              spread: false,
              position: rawSpan(10, 25),
              children: [
                {
                  type: "listItem",
                  checked: true,
                  position: rawSpan(10, 25),
                  children: [
                    {
                      type: "paragraph",
                      position: rawSpan(14, 25),
                      children: [{ type: "text", value: "done", position: rawSpan(14, 18) }],
                    },
                  ],
                },
              ],
            },
            {
              type: "table",
              align: ["left", null],
              position: rawSpan(25, 45),
              children: [
                {
                  type: "tableRow",
                  position: rawSpan(25, 35),
                  children: [
                    {
                      type: "tableCell",
                      position: rawSpan(25, 30),
                      children: [{ type: "text", value: "h1", position: rawSpan(25, 27) }],
                    },
                    {
                      type: "tableCell",
                      position: rawSpan(30, 35),
                      children: [{ type: "text", value: "h2", position: rawSpan(30, 32) }],
                    },
                  ],
                },
              ],
            },
            {
              type: "footnoteDefinition",
              identifier: "note",
              label: "note",
              position: rawSpan(45, 60),
              children: [
                {
                  type: "paragraph",
                  position: rawSpan(48, 60),
                  children: [{ type: "text", value: "referent", position: rawSpan(48, 56) }],
                },
              ],
            },
          ],
        };

        const decoded = decodeRoot(tree);

        assert(S.is(Root)(decoded));
        assert.strictEqual(decoded.children.length, 4);

        const paragraph = decoded.children[0];
        assert(S.is(Paragraph)(paragraph));
        assert(S.is(Delete)(paragraph.children[0]));
        assert(S.is(FootnoteReference)(paragraph.children[1]));

        const list = decoded.children[1];
        assert(S.is(List)(list));
        const item = list.children[0];
        assert(S.is(ListItem)(item));
        assert.strictEqual(item.checked, true);

        const table = decoded.children[2];
        assert(S.is(Table)(table));
        assert.deepStrictEqual(table.align, ["left", null]);
        const row = table.children[0];
        assert(S.is(TableRow)(row));
        assert(S.is(TableCell)(row.children[0]));

        const footnoteDefinition = decoded.children[3];
        assert(S.is(FootnoteDefinition)(footnoteDefinition));
        assert.strictEqual(footnoteDefinition.identifier, "note");
      });

      it("round-trips a decoded GFM tree back through encode", () => {
        const tree = {
          type: "root",
          position: rawSpan(0, 5),
          children: [
            {
              type: "table",
              align: ["center"],
              position: rawSpan(0, 5),
              children: [
                {
                  type: "tableRow",
                  position: rawSpan(0, 5),
                  children: [
                    {
                      type: "tableCell",
                      position: rawSpan(0, 5),
                      children: [{ type: "text", value: "x", position: rawSpan(0, 5) }],
                    },
                  ],
                },
              ],
            },
          ],
        };

        const decoded = decodeRoot(tree);
        const encoded = Result.getOrThrow(S.encodeUnknownResult(Root)(decoded));

        assert.deepStrictEqual<unknown>(encoded, tree);
      });

      it("rejects a checked value that is not a boolean", () => {
        assert.throws(() =>
          decodeRoot({
            type: "root",
            position: rawSpan(0, 1),
            children: [
              {
                type: "list",
                position: rawSpan(0, 1),
                children: [{ type: "listItem", checked: "yes", position: rawSpan(0, 1), children: [] }],
              },
            ],
          })
        );
      });
    });
  });
});

describe("node schema-derived properties", () => {
  const runs = { arbitrary: fcRuns(100) };

  it.effect.prop(
    "a generated leaf node is its own schema's member and survives an encode/decode round trip",
    [Arbitrary.schema(S.Union([Code, Text, InlineCode, Html, Definition, FootnoteReference]))],
    ([node]) =>
      Effect.gen(function* () {
        const schema = S.Union([Code, Text, InlineCode, Html, Definition, FootnoteReference]);
        assert.isTrue(S.is(schema)(node));
        const argument = S.decodeEffect(schema);
        const value2 = yield* S.encodeEffect(schema)(node);
        const value1 = yield* argument(value2);
        assert.deepStrictEqual(value1, node);
      }),
    runs
  );
});
