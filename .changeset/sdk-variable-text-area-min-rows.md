---
'@workflowbuilder/sdk': patch
---

`minRows` on `VariableTextArea` now sets how many rows the field shows before it scrolls, and the field cannot be resized below that. It had no effect before. The field does not grow with its content.
