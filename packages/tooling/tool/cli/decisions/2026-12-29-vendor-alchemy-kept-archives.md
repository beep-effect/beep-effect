---
title: A kept Alchemy archive differs from its build only where an install would need the build registry
date: 2026-12-29
reversal: Copy each build archive as served and drop the manifest edit; the overrides then point at archives whose sibling addresses name pkg.alchemy.run again, so the check's registry rule must go too.
governs:
  - src/commands/Vendor/internal/AlchemyTarball.ts#keptArchive
  - src/commands/Vendor/internal/AlchemyTarball.ts#writeArchive
  - src/commands/Vendor/internal/AlchemyVendor.rules.ts#manifestEdit
enforcedBy:
  - test/vendor-alchemy.test.ts#writes an archive the same way twice and keeps an unchanged one byte for byte
  - test/vendor-alchemy.test.ts#leaves symbolic links out of a kept archive and records them
  - test/vendor-alchemy.test.ts#replaces sibling addresses with versions of the pinned commit and adds the notice
---

Ported from Inventory Import's vendoring workflow. A build's package.json names its siblings by build registry addresses, and those builds expire a week after a newer main push, so an archive copied as served stops installing.

- Sibling addresses become `<version>-<commit7>` of the pinned commit, which the root overrides resolve to the kept files. The manifest's `"//"` notice says so and names the commit whose build was served, the Distilled commit for a package taken from it; `sources.json` records how many addresses changed.
- Symbolic links are left out, as `npm pack` leaves them out, and both the notice and `linksLeftOut` name each one.
- A changed archive is rebuilt from the build's own entries with their headers as served (paths, times, modes, owners, pax) and gzipped by the runtime's `CompressionStream`, which writes no time in the header, so a repin of the same commit under one Bun version writes the same bytes. Another runtime or zlib build may compress differently, and a repin under it then rewrites archives whose content is unchanged; the repo restricts `fflate` to tests. An archive with nothing to change keeps the build's bytes, so its `sha256` equals `registrySha256`.

Rejected: archives copied as served, because they reach the build registry on install.
