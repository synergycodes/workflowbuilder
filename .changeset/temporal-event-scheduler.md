---
'@workflowbuilder/temporal': minor
---

New runs start each step as soon as its inputs are ready, so a branch beside a waiting step runs to its end before the verdict; between steps with no path between them, the one earliest in the definition names the run's outcome, and a waiting result with `yieldsToFailure: true` is dropped when the run fails. A run started on an earlier version finishes on the runner it started on, and once a run has started on this version, roll workers forward only.
