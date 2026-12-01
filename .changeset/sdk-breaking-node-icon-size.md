---
'@workflowbuilder/sdk': major
---

**Breaking.** Node icons are a 36px square with an 18px glyph (46px and 24px before). In custom node templates render the icon inside `NodeIcon` with `size="inherit"` instead of `size="large"`, so the glyph takes its size from the icon tile. `--wb-public-node-icon-padding` defaults to 9px (`0.5625rem`) and now includes the 1px tile border; add 1px to a custom value to keep the old size. `--wb-public-node-icon-container-border-color` now colors the tile border only while the icon is disabled; otherwise the 1px border is transparent.
