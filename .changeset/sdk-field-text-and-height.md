---
'@workflowbuilder/sdk': patch
---

Input, Select and DatePicker fields use the Text field's Body text styles and exact heights (42, 36, 32 and 28px), so taller fields are 2–4px lower. `--wb-public-input-height-*` sets the height instead of a minimum, and the vertical part of `--wb-public-input-padding-*` no longer adds to it.
