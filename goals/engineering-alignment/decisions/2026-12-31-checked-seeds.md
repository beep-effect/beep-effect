---
title: Keep filesystem seed validation at the point of application
date: 2026-12-31
reversal: Restore finite constructor fields after migrating invalid seed callers to an explicit input type.
---

The filesystem helpers accept numeric modes so callers can exercise invalid inputs.
Applying a non-finite mode must still return BadArgument or throw EINVAL in the
synchronous API. Let the in-memory seed constructor accept those numbers too.
Keep finite validation on both encoding and decoding so invalid seeds cannot
cross the codec boundary. All other constructor checks remain active.

The lint rule rejects a disableChecks property even in a stored options object.
Test files may construct invalid inputs. In application and package code the
exception is confined to the decode property of an Effect schema decoding or
transformation call. Resolve namespace bindings so a shadowed import cannot
grant that exception.
