---
title: "D9: the app runs on the attorney's machine, and client data stays there"
date: 2026-08-17
reversal: "Write a new decision here that replaces D9 and says which machines may hold client files"
---

A ruling of the agentic CAD patent tooling goal, locked on 2026-08-17. It binds this goal.

**Decision.** The app runs on the attorney's box; heavy work goes to cloud APIs, not to the developer's workstation.

**Reason.** Keeps deployment simple and avoids routing privileged files through a non-lawyer's machine (Model Rule 5.3), while leaving cloud services fully available. One install, no second box to operate.

**Machine roles.** Two machines, two roles. D9 fixes all client-data processing on Machine A.

| | Machine A, the attorney | Machine B, the developer |
| --- | --- | --- |
| OS | Windows | Linux |
| GPU | NVIDIA RTX 3070, 8 GB (CUDA, CC 8.6) | 2x AMD Radeon AI PRO R9700, 64 GB (ROCm) |
| Holds client files | Yes | No, and must stay that way, except under the two D9 exceptions of 2026-10-05 and 2026-10-13 |
| Role | Runs the shipped app; all privileged processing | Development, and local LLM work on non-client data |
