---
'@workflowbuilder/sdk': major
---

**Breaking.** Node definitions are read once, when `<WorkflowBuilder.Root>` mounts, instead of each time the palette mounts. A layout that mounts `<WorkflowBuilder.Palette />` only after its `nodeTypes` arrive, or that registers a `getPaletteData` decorator after the Root mounted, now shows an empty palette. Mount the Root once the node types are ready, or give it a `key` that changes with them, and register decorators through `plugins`.
