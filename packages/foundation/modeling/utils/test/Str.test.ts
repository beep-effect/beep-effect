import { describe, expect } from "@effect/vitest"
import * as A from "effect/Array"
import { pipe } from "effect/Function"

import { it } from "@beep/test-runner"
import { Str } from "@beep/utils"

import manifest from "../package.json" with { type: "json" }

it("declares type-fest for consumers of string, option and struct signatures", () => {
  expect(manifest.dependencies).toHaveProperty("type-fest")
})

describe("@beep/utils Str.equivalence", () => {
  it("data-first: compares strings for equality", () => {
    expect(Str.equivalence("docs", "docs")).toBe(true)
    expect(Str.equivalence("docs", "tests")).toBe(false)
  })

  it("data-last: compares strings for equality", () => {
    expect(pipe("docs", Str.equivalence("docs"))).toBe(true)
    expect(pipe("docs", Str.equivalence("tests"))).toBe(false)
  })
})

describe("@beep/utils Str.orderAsc", () => {
  it("sorts strings in ascending order", () => {
    expect(A.sort(["tests", "docs"], Str.orderAsc)).toEqual(["docs", "tests"])
  })
})

describe("@beep/utils Str.prefix", () => {
  it("data-first: prepends prefix", () => {
    expect(Str.prefix("world", "hello_")).toBe("hello_world")
  })

  it("data-last: prepends prefix", () => {
    expect(pipe("world" as const, Str.prefix("hello_"))).toBe("hello_world")
  })
})

describe("@beep/utils Str.postfix", () => {
  it("data-first: appends postfix", () => {
    expect(Str.postfix("hello", "_world")).toBe("hello_world")
  })

  it("data-last: appends postfix", () => {
    expect(pipe("hello" as const, Str.postfix("_world"))).toBe("hello_world")
  })
})

describe("@beep/utils Str.snakeCase", () => {
  it("converts to snake_case", () => {
    expect(Str.snakeCase("fooBar")).toBe("foo_bar")
  })
})

describe("@beep/utils Str.kebabCase", () => {
  it("converts to kebab-case", () => {
    expect(Str.kebabCase("fooBar")).toBe("foo-bar")
  })
})

describe("@beep/utils Str.pascalCase", () => {
  it("converts to PascalCase", () => {
    expect(Str.pascalCase("foo_bar")).toBe("FooBar")
  })
})

describe("@beep/utils Str.snakeToPascal", () => {
  it("converts snake_case to PascalCase", () => {
    expect(Str.snakeToPascal("foo_bar")).toBe("FooBar")
  })
})

describe("@beep/utils Str.startsWith", () => {
  it("data-first: returns true when string starts with search", () => {
    expect(Str.startsWith("hello_world", "hello")).toBe(true)
  })

  it("data-first: returns false when string does not start with search", () => {
    expect(Str.startsWith("hello_world", "world")).toBe(false)
  })

  it("data-last: returns true when string starts with search", () => {
    expect(pipe("hello_world", Str.startsWith("hello"))).toBe(true)
  })

  it("data-last: returns false when string does not start with search", () => {
    expect(pipe("hello_world", Str.startsWith("world"))).toBe(false)
  })
})

describe("@beep/utils Str.endsWith", () => {
  it("data-first: returns true when string ends with search", () => {
    expect(Str.endsWith("hello_world", "world")).toBe(true)
  })

  it("data-first: returns false when string does not end with search", () => {
    expect(Str.endsWith("hello_world", "hello")).toBe(false)
  })

  it("data-last: returns true when string ends with search", () => {
    expect(pipe("hello_world", Str.endsWith("world"))).toBe(true)
  })

  it("data-last: returns false when string does not end with search", () => {
    expect(pipe("hello_world", Str.endsWith("hello"))).toBe(false)
  })
})

describe("@beep/utils Str.contains", () => {
  it("data-first: returns true when string contains search", () => {
    expect(Str.contains("hello_world", "lo_wo")).toBe(true)
  })

  it("data-first: returns false when string does not contain search", () => {
    expect(Str.contains("hello_world", "xyz")).toBe(false)
  })

  it("data-last: returns true when string contains search", () => {
    expect(pipe("hello_world", Str.contains("lo_wo"))).toBe(true)
  })

  it("data-last: returns false when string does not contain search", () => {
    expect(pipe("hello_world", Str.contains("xyz"))).toBe(false)
  })
})

describe("@beep/utils Str.repeat", () => {
  it("data-first: repeats string n times", () => {
    expect(Str.repeat("ab", 3)).toBe("ababab")
  })

  it("data-last: repeats string n times", () => {
    expect(pipe("ab" as const, Str.repeat(3))).toBe("ababab")
  })

  it("repeats zero times to empty string", () => {
    expect(Str.repeat("ab", 0)).toBe("")
  })
})

describe("@beep/utils Str.replaceWith", () => {
  it("data-first: replaces the first match with a callback", () => {
    expect(Str.replaceWith("beep beep", "beep", (match) => Str.toUpperCase(match))).toBe("BEEP beep")
  })

  it("data-last: replaces the first match with a callback", () => {
    expect(
      pipe(
        "beep beep",
        Str.replaceWith("beep", (match) => Str.toUpperCase(match))
      )
    ).toBe("BEEP beep")
  })

  it("matches a string search literally and passes the match offset", () => {
    expect(Str.replaceWith("axb a.b", ".", () => "!")).toBe("axb a!b")
    expect(Str.replaceWith("xay", "a", (match, offset) => `${match}@${String(offset)}`)).toBe("xa@1y")
  })
})

describe("@beep/utils Str.replaceAllWith", () => {
  it("data-first: replaces every match with a callback", () => {
    expect(Str.replaceAllWith("beep beep", /beep/g, (match) => Str.toUpperCase(match))).toBe("BEEP BEEP")
  })

  it("data-last: replaces every match with a callback", () => {
    expect(
      pipe(
        "beep beep",
        Str.replaceAllWith(/beep/g, (match) => Str.toUpperCase(match))
      )
    ).toBe("BEEP BEEP")
  })

  it("replaces every literal occurrence of a string search, including the empty string", () => {
    expect(Str.replaceAllWith("a.a.a", ".", () => "-")).toBe("a-a-a")
    expect(Str.replaceAllWith("ab", "", () => "|")).toBe("|a|b|")
  })

  it("replaces every match of a non-global RegExp and leaves the caller's RegExp untouched", () => {
    const vowel = /e/
    expect(Str.replaceAllWith("beep", vowel, () => "o")).toBe("boop")
    expect(vowel.global).toBe(false)
    expect(vowel.lastIndex).toBe(0)
  })

  it("keeps a sticky RegExp anchored, like native replaceAll with a gy RegExp", () => {
    expect(Str.replaceAllWith("eebe", /e/y, () => "o")).toBe("oobe")
    expect(Str.replaceAllWith("beep", /e/y, () => "o")).toBe("beep")
  })
})

describe("@beep/utils Str.truncate", () => {
  it("data-first: trims text before returning untruncated text", () => {
    expect(Str.truncate("  hello  ", 10)).toBe("hello")
  })

  it("data-first: truncates text and appends an ellipsis suffix", () => {
    expect(Str.truncate("  hello world  ", 5)).toBe("hello...")
  })

  it("data-last: truncates text and appends an ellipsis suffix", () => {
    expect(pipe("  beep effect  ", Str.truncate(4))).toBe("beep...")
  })
})
