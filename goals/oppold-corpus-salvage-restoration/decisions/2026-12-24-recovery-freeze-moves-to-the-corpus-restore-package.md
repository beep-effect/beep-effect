---
title: "The recovery freeze moves to the corpus restore package"
date: 2026-12-24
lane: "goals/great-deletion-p6-corpus-restore"
reversal: "Record a later freeze decision that replaces this one, and keep every manifest, ledger and output"
---

Benjamin ruled on 2026-12-24 that the restore tool stays and is made runnable. This record changes the freeze for the recovery runs. It does not resume the goal, which stays paused.

**What changed.** The restore code moved out of the repo CLI into `packages/tooling/tool/corpus-restore`. The code in it and in `packages/drivers/libpff` has also changed since the freeze of 2026-10-14. The source identity of the runner is therefore a new one.

**The old commit cannot be used.** The 2026-10-14 manifests name codeHead 08afe6715d2715713618b2d9f2ea64c8aba6b6b7. The old launcher compares the old Corpus command folder with that commit. That folder has moved and changed, and the commit is on neither `main` nor the recovery tag pre-great-deletion-2026-12-24.

**The source check stays.** The package has a new launcher, the command `restore-launch`. It keeps every refusal of the old one, with the same exit codes, and it accepts only the ordinals 7, 8 and 9. It runs from the checkout it is started in, and every location is an argument. Its source check covers `packages/tooling/tool/corpus-restore` and `packages/drivers/libpff`, and a difference from the manifest's codeHead still stops the run with exit 71.

**Ordinals.**

- Ordinal 5 never gets a third attempt.
- Ordinals 7, 8 and 9 have never started. Each gets a new manifest.
- A new manifest is written and committed only when its run is about to start. It needs the merged commit, the digest of the launcher file at that commit and the engine versions installed that day. None is written now.

**What does not change.** The 2026-10-14 manifests, the sealed ledgers and the outputs stay as they are. So do the membership, the time, size and free-space limits, and the rule of one attempt for each of the ordinals 7, 8 and 9.

**Proof so far.** The tool is proven on made-up data only. A real run also needs the corpus data back on a disk, and it starts only after Benjamin resumes the goal.
