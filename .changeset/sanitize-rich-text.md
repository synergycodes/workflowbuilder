---
'@workflowbuilder/sdk': major
---

**Breaking.** The `RichText` form element sanitizes its `text` with DOMPurify and keeps only inline formatting (`b`, `strong`, `i`, `em`, `u`, `s`, `code`, `br`) and links (`a` with `href`, `target` and `rel`). Other tags, such as `p`, `ul` or `img`, and every other attribute, such as `class` or `style`, are removed. Split block content into several `RichText` or `Label` elements.
