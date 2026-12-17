---
'@workflowbuilder/temporal': patch
---

`lazyClient` connects over TLS to an IP address on Node.js 25 and newer, which reject the address as a TLS server name. This needs `@temporalio/*` 1.27 or newer.
