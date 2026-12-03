---
'@workflowbuilder/sdk': patch
---

Input, Select and DatePicker fields use the Body text styles and an exact height (42, 36, 32 and 28px), so an Input or a Select is 2–4px lower. `--wb-public-input-height-*` sets the height instead of a minimum, and the vertical part of `--wb-public-input-padding-*` no longer adds to it.
