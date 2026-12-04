---
'@workflowbuilder/ui': patch
---

`Input`, `Select` and `DatePicker` use the Body text styles and no longer crop the bottom of letters such as g, p and y. Their height is now exact (42, 36, 32 and 28px), so an `Input` or a `Select` is 2–4px lower: `--wb-public-input-height-*` sets the height instead of a minimum, and the vertical part of `--wb-public-input-padding-*` no longer adds to it.
