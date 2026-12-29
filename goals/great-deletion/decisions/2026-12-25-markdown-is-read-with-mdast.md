---
title: "Markdown is read with the mdast packages"
date: 2026-12-25
reversal: "Remove the two mdast packages and read micromark's tokens directly"
---

Question: what reads Markdown once the in-house parser is gone?

Answer: `mdast-util-from-markdown` and `mdast-util-gfm`, declared next to
`micromark`. They build the document tree that `micromark` itself does not.

Rejected: a small reader of our own over the tokens of `micromark`.
