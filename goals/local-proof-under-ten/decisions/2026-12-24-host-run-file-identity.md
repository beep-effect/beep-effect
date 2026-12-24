---
title: "Host run files record their own identity"
date: 2026-12-24
pullRequest: 3817
reversal: "Write empty registry files again and judge every run by the PID in its file name."
---

Each host-runs file now holds a beep-host-run/v1 record: whether the run is light, its PID namespace and process start time, and the slot it belongs to. The file name stays `<pid>-<random>`, because inventory-import deletes registry files with any other name, so a `-light` suffix would erase the run. Light runs hold no slot. A nested run writes its own file naming the holder and the holder's birth time, so a killed holder's slot and place last until its nested runs exit. A PID is probed only in the namespace that recorded it, and a different start time proves the recorded run ended. Readers that ignore the contents count light and nested files as ordinary runs, which can only make them wait longer or start narrower.
