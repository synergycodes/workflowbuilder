---
'@workflowbuilder/sdk': patch
---

Edges can be hovered and selected along their whole length on a page whose CSS dashes SVG paths (`svg path { stroke-dasharray: … }`), and such a rule no longer dashes the edge line. To dash an edge yourself, pass `style` to `EnhancedBaseEdge` or set `lineType` on `EdgePath`.
