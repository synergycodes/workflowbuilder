---
'@workflowbuilder/ui': minor
---

`useEdgeStyle` takes `runState` (`pending`, `running`, `completed`, `outOfRun`), `tone` (`EDGE_RUN_TONES` or a custom name, the colour of that run state, ignored without `runState`) and `lineType` (`solid`, `dashed`), styled through the new `--wb-public-edge-run-status-stroke-<tone>`, `--wb-public-edge-dash-*` and `--wb-public-edge-animation-running` variables.
