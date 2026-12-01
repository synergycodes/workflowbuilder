---
'@workflowbuilder/ui': patch
---

`Input`, `Select` and `DatePicker` follow the Text field: Body text styles (12px at 130%, 14px at 140% in size `l`) and exact heights of 42, 36, 32 and 28px, so controls that were taller (an `Input`, or a `Select` with its caret) are 2–4px lower and `--wb-public-input-height-*` now sets the height instead of a minimum, so the vertical part of `--wb-public-input-padding-*` no longer adds to it. The `Select` value no longer crops the bottom of letters such as g, p and y.
