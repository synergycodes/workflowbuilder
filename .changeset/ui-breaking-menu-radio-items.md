---
'@workflowbuilder/ui': major
---

**Breaking.** A `Menu` item renders as a radio item only when it defines `selected`. Before, one item with `selected` made every item of the menu a radio item. Give every item of a selectable group `selected`, `true` or `false`.
