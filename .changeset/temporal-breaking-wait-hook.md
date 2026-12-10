---
'@workflowbuilder/temporal': minor
---

**Breaking.** For custom engine adapters: the wait hook `awaitResolution` now returns a `ParkedNode`, `{ resolution, abandon? }`, instead of a promise of the completion. Return that promise as `resolution`, and add `abandon` so a wait with `yieldsToFailure` can be dropped when the run fails.
