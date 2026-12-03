---
'@workflowbuilder/sdk': major
---

**Breaking.** After a failed `api` load (a non-2xx status, a network error or a body that is not JSON), the editor no longer opens the template selector and refuses to save for the rest of that `<WorkflowBuilder.Root>` mount, so it can no longer overwrite the workflow on the server that it could not load; a manual save shows the save error. Read `loadFailed` in `onLoad` to tell the user and offer a reload: a new Root mount loads again.
