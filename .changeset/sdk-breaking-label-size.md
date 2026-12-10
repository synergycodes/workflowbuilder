---
'@workflowbuilder/sdk': major
---

**Breaking.** `size` is removed from the `Label` uischema element and from the `FormControlWithLabel` component: a form label has one text size. Delete the option. To emphasise a `Label` element, set `variant: 'title'`.
