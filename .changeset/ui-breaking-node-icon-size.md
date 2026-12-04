---
'@workflowbuilder/ui': major
---

**Breaking.** `NodeIcon` is 36px with an 18px glyph (46px and 24px before). Render the icon inside `NodeIcon` sized in `em`, for example the library's `Icon`, otherwise it keeps its own size and the header ports are not centred on it. `--wb-public-node-icon-padding` defaults to 9px (`0.5625rem`) and now includes the 1px tile border; add 1px to a custom value to keep the old size. `--wb-public-node-icon-container-border-color` now colors the tile border only while the icon is disabled; otherwise the 1px border is transparent.
