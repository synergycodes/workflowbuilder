---
'@workflowbuilder/sdk': major
---

**Breaking.** Once the SDK's code editor in the Import or Export window first loads, it sets Ace's session default `useWorker` to `false`, so an app that shares the SDK's `ace-builds` instance gets no Ace worker in its own editors. Set `useWorker: true` on those editors.
