---
'@workflowbuilder/sdk': patch
---

Typing `{{` before an existing variable in a variable text field no longer corrupts the text. Before, a brace vanished, a character was duplicated, the caret jumped to the end of the field and the variable picker did not open, so a variable could not be inserted there.
