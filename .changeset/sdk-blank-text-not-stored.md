---
'@workflowbuilder/sdk': patch
---

`VariableText` and `VariableTextArea` controls store no value, and `TextArea` an empty string, instead of whitespace-only text, matching the form validation, which treats blank text as missing. Whitespace-only text saved earlier changes the next time its field is edited.
