---
'@workflowbuilder/sdk': major
---

**Breaking.** The SDK no longer calls immer's `setAutoFreeze(false)` when it loads, so an app that shares its immer instance with the SDK gets immer's default auto-freeze back. Call `setAutoFreeze(false)` in the app if its own code writes into objects produced by immer.
