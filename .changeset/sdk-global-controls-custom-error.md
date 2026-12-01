---
'@workflowbuilder/sdk': major
---

**Breaking.** The `MessageOnError` entry of `globalControls` listens on `#/properties/customError` instead of `#/properties/missingPreviousVariable` and carries no default `text`, so the message shown in the properties panel is the one in the custom error itself. A custom error in `properties.customErrors` with `instancePath: '/missingPreviousVariable'` still marks the node, but its message no longer shows in the properties panel: set `instancePath: '/customError'` on it instead.
