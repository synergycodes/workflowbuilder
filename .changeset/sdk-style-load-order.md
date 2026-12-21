---
'@workflowbuilder/sdk': patch
---

SDK styles no longer depend on whether the app loads `@workflowbuilder/ui` before or after the SDK's stylesheet; a host override with an id that tied with an SDK rule, or beat it only by element names, now needs the root class once more, as in `#app .workflow-builder-root.workflow-builder-root .x`, which also works on 4.0.0.
