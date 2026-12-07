---
'@workflowbuilder/sdk': major
---

**Breaking.** The code editor in the Import and Export windows no longer starts an Ace web worker, which a Content Security Policy without `worker-src blob:` reported as a violation: once it first loads, it sets Ace's session default `useWorker` to `false`, so an app that shares the SDK's `ace-builds` instance gets no Ace worker in its own editors. Set `useWorker: true` on those editors.
