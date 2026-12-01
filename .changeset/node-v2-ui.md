---
'@workflowbuilder/ui': major
---

**Breaking.** Canvas nodes follow DS Node v2: 258px wide, with an inset stroke and an icon tile without a visible border. The node width is `16.125rem`, so it now scales with the root font size.

Migration:

- `--wb-public-node-padding` now sets only the horizontal body padding and `--wb-public-node-gap` only the gap between body children; the new `--wb-public-node-body-padding-block` sets the vertical body padding. The header no longer follows them: set its padding and gap with the new `--wb-public-node-header-padding-block`, `--wb-public-node-header-padding-inline` and `--wb-public-node-header-gap`, which also keep the header ports centred when set on `NodePanel.Root` or an ancestor.
- The node stroke is an inset `outline` instead of a `border`, so the node keeps its size. A rule that set `border` or `border-color` on the node no longer changes the stroke; set `outline-color` instead.
