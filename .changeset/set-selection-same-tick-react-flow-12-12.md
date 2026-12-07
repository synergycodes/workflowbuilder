---
'@workflowbuilder/sdk': patch
---

With React Flow 12.12, two `useSetSelection` calls in the same tick left both selections in place. The last call now replaces the first, as it does on earlier React Flow versions.
