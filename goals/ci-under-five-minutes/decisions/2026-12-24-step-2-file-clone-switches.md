---
title: "Step 2 turns off Bun's file cloning instead of moving the patch"
date: 2026-12-24
lane: "perf/ci-fleet-install-clone"
pullRequest: 3867
reversal: "Remove BUN_CONFIG_DISABLE_ioctl_ficlonerange and BUN_CONFIG_DISABLE_COPY_FILE_RANGE from the install step of setup-monorepo-ci"
---

The plan was to move the `@alchemy.run/aws` patch into our own code, because installing it cost every fleet job about a minute. The cost was not the patch but how Bun copies the package it patches: file by file, about 35,700 files, trying the `FICLONE` ioctl first and `copy_file_range` second. On the fleet's XFS root both clone the file, which writes the source to disk first.

Two environment variables on the install step turn both off. Heavy / Build then installed in 5.7 s, against 76.9 s with only `copy_file_range` off. Check, Docgen and Doctest installed in 5.5 to 5.8 s on the same head.

The patch stays as it is, so nothing about roles, permission boundaries or function URLs changes.
