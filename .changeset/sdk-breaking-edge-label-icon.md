---
'@workflowbuilder/sdk': major
---

**Breaking.** `EdgeLabel` no longer accepts `icon`. The component never rendered it, so remove the prop; to show an icon, pass it in `content`.
