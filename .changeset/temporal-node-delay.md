---
'@workflowbuilder/temporal': minor
---

`BaseNode` gains an optional `delay` (`{ after }`): the period of a step that waits with nobody acting on it. The runner does not read it; whatever builds the workflow input lifts it out of `config`, as it does `decisionRequest`.
