---
'@workflowbuilder/sdk': patch
---

DOMPurify is no longer bundled into the SDK build: the editor uses the `dompurify` installed with the package, so its security updates and audits apply to the copy that runs; the SDK sanitizes with its own DOMPurify instance, so the host's configuration does not apply to it.
