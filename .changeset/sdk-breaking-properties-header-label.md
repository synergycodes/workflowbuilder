---
'@workflowbuilder/sdk': major
---

**Breaking.** `headerLabel` on `WorkflowBuilderPropertiesPanelProps` (`PropertiesBarProps` in 3.0.0) is shown only while nothing is selected; with a selection the header shows the selected node or edge, and `headerLabel` still names the panel region for screen readers. Render own header text that must stay visible with `PropertiesPanelHeaderContent`.
