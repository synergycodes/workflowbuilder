---
'@workflowbuilder/sdk': major
---

**Breaking.** Uischema options that no renderer read are removed from the types: `inputType` on a `Text` element, `variant` on a `MessageOnError` element, and `required`, `size` and `variant` on a `RichText` element. They never changed the form, so delete them from your uischemas.
