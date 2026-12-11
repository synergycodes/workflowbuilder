---
'@workflowbuilder/temporal': patch
---

`resolveNode` answers `run_not_found` instead of throwing when a cancel closes the run while the verdict is being written.
