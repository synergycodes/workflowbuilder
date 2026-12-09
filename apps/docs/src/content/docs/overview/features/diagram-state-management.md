---
title: Diagram State Management
description: How Workflow Builder manages canvas state - nodes, edges, undo/redo, and auto-save.
sidebar:
  order: 1
---

The diagram state is the central data model of Workflow Builder. It holds all nodes, edges, global variables, layout direction, and the diagram name. Everything the user does on the canvas (placing nodes, drawing edges, moving elements) updates this state.

## State structure

The diagram is serialized as a flat JSON object:

```json
{
  "name": "My Workflow",
  "globalVariables": {},
  "layoutDirection": "DOWN",
  "nodes": [...],
  "edges": [...]
}
```

This is the same format used when saving to local storage, sending to an API, or passing in via props.

## Canvas interactions

The canvas is an infinite whiteboard built on React Flow:

- **Drag and drop** nodes from the palette onto the canvas
- **Pan** with the scroll wheel, or by dragging the canvas with the middle or right mouse button
- **Zoom** with `Ctrl` / `Cmd` and the scroll wheel, or with the keyboard shortcuts below
- **Select** nodes and edges by clicking; drag on the canvas background to draw a selection box, or add to the selection with `Cmd` + click (macOS) or `Ctrl` + click (Windows/Linux)
- **Move** nodes by dragging them
- **Connect** nodes by dragging from a node's handle to another node
- **Delete** selected elements with the Delete or Backspace key

## Undo / Redo

The undo/redo history tracks node-related actions. Users can undo and redo using:

- `Ctrl+Z` / `Cmd+Z` - undo
- `Ctrl+Shift+Z` / `Cmd+Shift+Z` - redo

The undo/redo stack is powered by the [Undo/Redo plugin](/plugins/undo-redo/), which lives in the demo app (`apps/demo`), not in the SDK.

## Auto-save

Workflow Builder automatically persists workflow changes in the background without interrupting the user experience: after a change that comes more than 10 seconds after the last save, before the user exits the application, and when the editor unmounts, for example on a route change in a single-page app. It writes only unsaved changes, so a tab the user only looked at never writes. `autoSave: false` on the integration turns this off; see [Automatic saves](/guides/configuring-the-editor/#automatic-saves). The save destination depends on the integration strategy:

- **localStorage** - saves to `localStorage` under the key `workflowBuilderDiagram`, making it suitable for prototypes and single-user setups
- **REST API** - POSTs the diagram JSON to your endpoint, supporting production-grade, multi-user environments
- **via callback** - calls your `onDataSave` with `isAutoSave: true`

## Keyboard shortcuts

| Action      | Windows / Linux | macOS         |
| ----------- | --------------- | ------------- |
| Copy        | `Ctrl+C`        | `Cmd+C`       |
| Paste       | `Ctrl+V`        | `Cmd+V`       |
| Cut         | `Ctrl+X`        | `Cmd+X`       |
| Select all  | `Ctrl+A`        | `Cmd+A`       |
| Zoom in     | `Ctrl++`        | `Cmd++`       |
| Zoom out    | `Ctrl+-`        | `Cmd+-`       |
| Zoom to fit | `Shift+1`       | `Shift+1`     |
| Undo        | `Ctrl+Z`        | `Cmd+Z`       |
| Redo        | `Ctrl+Shift+Z`  | `Cmd+Shift+Z` |

## See also

- [via callback](/get-started/persistence/callback/) - pass diagram data and save callbacks as React props
- [localStorage](/get-started/persistence/localstorage/) - persist diagrams to browser localStorage
- [REST API](/get-started/persistence/rest-api/) - load and save diagrams from a backend REST API
- [Undo / Redo plugin](/plugins/undo-redo/) - local session history with keyboard shortcuts
