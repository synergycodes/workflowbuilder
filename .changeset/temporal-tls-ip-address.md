---
'@workflowbuilder/temporal': patch
---

`lazyClient` now connects over TLS to an IP address on Node.js 25 and newer too, as it already did on Node.js 24 and older. On the newer versions this needs `@temporalio/*` 1.27 or newer.
