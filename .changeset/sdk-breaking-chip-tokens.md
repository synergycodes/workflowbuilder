---
'@workflowbuilder/sdk': major
---

**Breaking.** The Chip color tokens come in `bg` / `fg` pairs: `--wb-ds-components-chips-solid` is now `--wb-ds-components-chips-bg-solid`, `--wb-ds-components-chips-solid-text` is now `--wb-ds-components-chips-fg-solid`, and `--wb-ds-components-chips-inset-outline` is now `--wb-ds-components-chips-fg-outline`. A `var()` of an old name resolves to nothing, so rename your overrides.
