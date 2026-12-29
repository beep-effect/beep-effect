# Package decisions

A package decision records why one package's code is the way it is. Write one
only when all three hold:

1. A named rejected alternative exists that a competent agent would choose again.
2. Undoing the decision stays green, or turns a check red without telling the
   reader why.
3. It governs more than one statement, or crosses a security, legal, protocol,
   data or package boundary.

Otherwise move the knowledge to the first rung that carries it: a name, a type
or schema, an assertion, a test title, or exported JSDoc `**Gotchas**`.

Each decision is `<package>/decisions/<YYYY-MM-DD>-<slug>.md`. Frontmatter:
`title`, `date`, `reversal`, `governs` (non-empty list of
`<package-relative path>#<declaration>` anchors; a JSON file takes
`#<section>.<key>`, an array of strings `#<array>.<string>`), `enforcedBy` (list, may be
empty, of `<test path>#<describe or test title>` or `lint:<rule>`, written
only after the stated reversal turned that check red in a scratch copy),
optional `supersedes` and `pullRequest`. The body holds at most 12 lines and
no code fences: the decision, the reason, `Rejected:` and, if any,
`Accepted limit:`. The slug is the id; superseding deletes the old file in the
same change. Source may cite one with a line comment `// decision: <slug>`
alone on its line. `bun run beep decisions check` resolves every anchor and
pointer; `bun run beep decisions for <path>` lists the decisions governing a
file.
