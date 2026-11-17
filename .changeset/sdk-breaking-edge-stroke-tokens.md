---
'@workflowbuilder/sdk': major
---

**Breaking.** `--wb-ds-canvas-edge-stroke-bold` and `--wb-ds-canvas-edge-stroke-critical` are removed, and `--wb-ds-canvas-edge-stroke-regular` is 1px instead of 2px, so an edge label's border is 1px, also when selected (2px and 3px before). Use `var(--wb-ds-size-37)` (3px) for the bold stroke, `var(--wb-ds-size-25)` (2px) for the previous regular one, and `var(--wb-ds-colors-red-500)` in Light or `var(--wb-ds-colors-red-400)` in Dark for the critical stroke; set `--wb-public-edge-label-border-size` and `--wb-public-edge-label-border-size-selected` to keep the previous label borders.
