---
'@workflowbuilder/ui': major
---

**Breaking.** The icons inside `@workflowbuilder/ui` components take their color from CSS `color`: a `fill` rule on their `svg` no longer reaches the shapes. Tint them through `color` instead.
