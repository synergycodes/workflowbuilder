---
'@workflowbuilder/ui': major
---

**Breaking.** `shape` is now the geometry and `variant` the style, as on `Button`: on `NavButton` and `Menu.TriggerButton` replace `variant="round"` with `shape="round"` and drop `variant="square"`, which is the default `shape` (`variant` and `NAV_BUTTON_VARIANTS` now hold `'default' | 'plain'`, and the new `NavButtonShape` / `NAV_BUTTON_SHAPES` hold `'square' | 'round'`), and on `SegmentPicker` replace `shape="circle"` with `shape="round"`. `--wb-public-segment-picker-circle-border-radius` keeps its name and styles `shape="round"`.
