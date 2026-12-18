---
'@workflowbuilder/sdk': patch
---

SDK styles no longer depend on whether the app loads `@workflowbuilder/ui` before or after the SDK's stylesheet. An override written as `#app .workflow-builder-root .x` now loses to SDK rules in every load order; write `#app .workflow-builder-root.workflow-builder-root .x`, which also works on 4.0.0.
