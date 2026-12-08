---
'@workflowbuilder/sdk': major
---

**Breaking.** The 3.x way of extending the editor header, the palette and the properties panel is removed; `builtInControls`, the `…Content` and `…MenuItem` components, `useWorkflowBuilderState()` and `useWorkflowBuilderActions()` are the only way. Using a removed element logs a `console.warn` naming its replacement and linking its section of the upgrade guide, in production too. Removed, with the replacement:

- the `OptionalAppBarTools` slot -> `EditorHeaderToolsContent`, plus `builtInControls={{ save: false }}` to hide Save and `autoSave: false` in `integration` to stop the automatic saves;
- the `OptionalAppBarControls` slot -> `EditorHeaderControlsContent`;
- the `OptionalFooterContent` slot -> `PaletteFooterContent`;
- the `getControlsDotsItems` function decorator -> `WorkflowMenuItem`, plus `builtInControls` to hide `export` and `import`;
- `onDuplicateClick` on `ProjectSelectionProps` -> `WorkflowMenuItem`;
- `onMenuHeaderClick` on `WorkflowBuilderPropertiesPanelProps` (`PropertiesBarProps` in 3.0.0) -> `PropertiesPanelMenuItem`;
- `PropertiesPanelFooter` -> `PropertiesPanelFooterContent`, which also renders from outside the panel's content;
- `ProjectSelection`, `ProjectSelectionProps` and the `'ProjectSelection'` slot -> no direct replacement: menu items go through `WorkflowMenuItem`, `builtInControls` hides `settings` and `workflowRename`, the built-in title hides with `builtInControls={{ workflowName: false, folderName: false }}`, and an own title is built from `useWorkflowBuilderState().workflowName` with `setWorkflowName` and `openSettings` from `useWorkflowBuilderActions()`.
