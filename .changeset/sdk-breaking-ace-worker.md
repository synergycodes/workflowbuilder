---
'@workflowbuilder/sdk': major
---

**Breaking.** The SDK sets Ace's session default `useWorker` to `false`, so an app that shares the SDK's `ace-builds` instance gets no Ace worker in its own editors. Set `useWorker: true` on those editors.
