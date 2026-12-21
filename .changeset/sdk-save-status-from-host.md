---
'@workflowbuilder/sdk': patch
---

With the `props` strategy, the editor now reports the status `onDataSave` returns instead of treating any non-empty value as a success: `'error'`, a rejection or any value other than `'success'` and `'alreadyStarted'` shows the error snackbar, makes `save()` resolve `'error'` and keeps the changes unsaved; `'alreadyStarted'` shows nothing. A save that ends after its editor unmounted shows no snackbar.
