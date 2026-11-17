---
'@workflowbuilder/sdk': patch
---

The code editor in the Import and Export windows no longer tries to start an Ace web worker when it opens, which a Content Security Policy without `worker-src blob:` reported as a violation.
