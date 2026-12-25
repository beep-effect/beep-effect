# Philosophy

beep-effect wants a repo where experimentation is cheap and quality is not.

The architecture is built for a workflow where new domains, slices, and product
ideas appear quickly. That only works if the repo has strong defaults. Without
defaults, every experiment invents its own package boundaries, every contributor
chooses a slightly different file shape, and every successful prototype becomes
harder to promote into real product code.

The answer is not one giant framework package. The answer is a repeated slice
shape with clear boundaries.

## The Core Bet

The core bet is:

```txt
high modularity + consistent topology > low ceremony + improvised structure
```

The structure is not there to slow work down. It is there to make experiments
portable. A `Membership` concept should feel the same across domain, use-cases,
config when meaningful config contracts exist, server, client, and UI.
Once you know the slice grammar, you can move quickly without hunting.

## Why Topology Carries So Much Weight

Humans read code the same way they read a map: nearby files set expectations
for what any given file is allowed to mean. When the topology is vague, every
reader has to reconstruct intent from the contents; when it is explicit,
the path itself tells you what is and is not in scope before you open the
file. This shortens code review, lowers onboarding cost, and prevents the
slow drift where similar concepts grow incompatible shapes across slices.

This is why role suffixes matter. `Membership.events.ts` and
`Membership.event-handlers.ts` are slightly more verbose than one generic
`events.ts`, but they prevent the most expensive class of mistake: writing
the right idea in the wrong layer. The role suffix is a precondition check
that runs at file-name time, not test time, and it runs in the reader's head
before any tooling is involved.

## What The Architecture Is Protecting

The architecture protects:

- domain language from driver leakage
- domain behavior from hidden config/runtime reads
- domain shape from type-only drift and duplicate runtime validation
- application intent from server adapter concerns
- drivers from product-specific business concepts
- config contracts from becoming env access or constants dumps
- shared from becoming a junk drawer
- UI from becoming the real application layer
- experiments from becoming unremovable global runtime dependencies

The point is not purity for its own sake. The point is preserving optionality.
If a slice is isolated, it can be rewritten, removed, tested, forked, or promoted
without dragging the whole repo with it.

## The Shape Of A Good Slice

A good slice has a small rich domain, explicit use-cases, typed config
contracts when needed, boring adapters, and driver APIs that stay technical
rather than product-aware.

The slice should answer:

- What does this domain mean?
- What application actions can be performed?
- Which runtime/application configuration contracts are needed?
- What ports does the application need?
- Which adapters implement those ports?
- Which drivers make those adapters safe?
- Which UI/client surfaces expose the behavior?

When those answers are visible in topology, the repo becomes easier to work in
than a flat pile of clever abstractions.
