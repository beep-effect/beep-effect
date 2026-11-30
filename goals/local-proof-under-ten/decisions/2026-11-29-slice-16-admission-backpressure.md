---
title: "Slice 16 provides typed admission backpressure"
date: 2026-11-29
kind: checkpoint
lane: "t3/typed-admission-backpressure"
reversal: "Revert the slice to restore the original progress messages. The journal and admission protocols require no migration."
---

The admission wait folds retained journal transitions and the live scheduler capacity snapshot into a typed advisory. The local wait clock starts at the same point as before. At two minutes it still prompts the caller to inspect the wait, and at ten minutes it also tells the caller how to record a final-check skip and use hosted proof. Admission keeps waiting after the advisory. The scheduler reads retained rows at the existing milestones and treats unreadable history as empty. It uses the pressure values the promotion scan already collected.

Pure fixtures cover both milestones, settled and unrelated journal rows, and absent history. The scheduler progress test checks that the hosted advice prints once and never before 600 seconds. Hosted CI supplies the coverage proof.
