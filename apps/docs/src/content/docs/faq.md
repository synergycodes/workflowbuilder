---
title: FAQ
description: Frequently asked questions about Workflow Builder for developers.
---

## General

1. **What is Workflow Builder?**
   Workflow Builder is a frontend SDK for building visual workflow editors inside your own product. It lets you embed a drag-and-drop workflow designer into your SaaS while keeping execution, pricing, and business logic fully in your backend.

2. **Is Workflow Builder a product or an SDK?**
   It is a white-label SDK, not a standalone SaaS product. You install the editor from npm (`@workflowbuilder/sdk`) and run workflows on your own Temporal, self-hosted or Temporal Cloud. Both become part of your application, and nothing in your deployment depends on a service run by the Workflow Builder team.

3. **Who is Workflow Builder for?**
   Workflow Builder is built for SaaS companies adding workflow capabilities, AI/automation product teams, and engineering teams building visual configuration tools. It is not for end users looking for a ready-made automation tool.

4. **Why use Workflow Builder instead of building a workflow editor ourselves?**
   Building a basic drag-and-drop canvas takes days. Turning it into a production-ready workflow editor takes months. The complexity hides in details that only surface during real usage:
   - Edge routing that avoids overlapping nodes
   - Undo/redo across node moves, property edits, and connection changes
   - Keyboard shortcuts and accessibility (WCAG compliance)
   - State management that stays performant at hundreds of nodes
   - Serialization and deserialization with schema validation
   - A properties panel driven by configuration, not hardcoded per node type

   Workflow Builder ships all of this out of the box. You skip the infrastructure work and go straight to building the nodes and logic that are specific to your product.

5. **How is Workflow Builder different from n8n, Make, or Zapier?**
   n8n, Make, and Zapier are automation products: you build and run workflows inside their application. Their editors are tightly coupled to their execution engines, databases, and APIs, so you cannot take the visual editor out as a standalone component.

   Workflow Builder is a frontend SDK designed for teams that need an embedded workflow editor to build their own automation or AI-powered products. The editor renders as React components inside your app, your developers define the node types, and the `@workflowbuilder/temporal` plugin runs what people draw on your own Temporal. The Community Edition is licensed under Apache 2.0. The Enterprise Edition uses a perpetual commercial license. Both editions allow embedding in your own product.

   The editor also works alone: it saves each workflow as JSON that your own execution layer can consume.

6. **How does Workflow Builder relate to React Flow?**
   Workflow Builder is built on top of [React Flow](https://reactflow.dev/) (@xyflow/react). It extends React Flow with a production-ready workflow editor layer: a node library, schema-driven properties panel, design system, serialization, and plugin architecture.

   If you've evaluated React Flow directly, Workflow Builder is the answer to "what would it take to turn React Flow into a shippable workflow editor." React Flow stays available underneath: pass its props through `reactFlowProps`, except the few the editor sets itself (such as `nodes` and `edges`), and call its hooks, such as `useReactFlow()`, inside `WorkflowBuilder.Root`. You start from a complete editor rather than a blank canvas.

7. **What does the workflow JSON output look like?**
   Workflows serialize to a flat JSON structure:

   ```json
   {
     "name": "My Workflow",
     "layoutDirection": "DOWN",
     "globalVariables": {},
     "nodes": [
       {
         "id": "440ccd46-...",
         "type": "node",
         "position": { "x": 18, "y": 144 },
         "data": {
           "properties": {
             "label": "Start Workflow",
             "title": "Trigger",
             "subtitle": "Initiate workflows"
           },
           "type": "trigger",
           "icon": "Lightning",
           "isStartNode": true
         }
       }
     ],
     "edges": [
       {
         "source": "440ccd46-...",
         "target": "da47caa9-...",
         "type": "labelEdge",
         "data": { "label": "Our website" }
       }
     ]
   }
   ```

   Node and edge types follow React Flow conventions. The `data.properties` object is where your custom per-node configuration lives - it maps directly to whatever your execution engine expects. The optional `data.isStartNode` flag marks the node your run begins at, so your engine can find the entry point without inferring it from the graph shape or matching on a node type.

8. **How do I add custom nodes?**
   A custom node type is a definition you pass in `nodeTypes`: a JSON Schema for its properties, an optional UI schema for the form, default values, a label and an icon. A React component for its look is optional. The schema drives the properties panel automatically - you define fields, validation rules, and defaults, and Workflow Builder generates the configuration UI. See the [Add Custom Node Type](/guides/add-a-custom-node/) guide for a step-by-step tutorial.

9. **How customizable is the UI?**
   Workflow Builder is a fully white-label SDK, so you can adjust:
   - Colors, typography, layout
   - Dark / light mode
   - Node visuals
   - Panels and controls

   Once embedded, Workflow Builder can look and feel like your branded product.

10. **Can Workflow Builder support AI agents?**
    Yes. Workflow Builder is execution-agnostic - each node in the visual diagram maps directly to a step your backend processes. Teams use it to design agent pipelines, prompt chains, decision trees, and tool-calling flows. You define node types for your AI operations (LLM calls, retrieval steps, tool use) and write their executors, which can call any model or agent framework. The `@workflowbuilder/temporal` plugin runs the diagram and handles retries and timeouts, and a human decision step after an AI step makes the run wait until a person approves the result. The reference worker in the repository calls the model through an OpenAI-compatible API.

## Technical

11. **How do I install Workflow Builder?**
    The editor is on npm as `@workflowbuilder/sdk` and the Temporal plugin as `@workflowbuilder/temporal`; the reference apps and backend run from the repository. See [React Component](/get-started/quick-start/wb-as-react-component/) to add the editor to your app and [Run on Temporal](/guides/use-with-temporal/) for the plugin.

12. **What technologies and libraries are used?**
    Workflow Builder is built on a modern, modular tech stack:
    - **`@workflowbuilder/ui`** - our component library (built on the headless Base UI) for customizable, accessible UIs.
    - **JSONForms** - enables dynamic creation of node properties through JSON Schema.
    - **React** - the frontend library for building the editor UI.
    - **Zustand** - lightweight state management, integrated with React Flow.
    - **React Flow (xyflow)** - the diagramming library for the canvas.
    - **Temporal** - durable execution of what people draw, through the `@workflowbuilder/temporal` plugin.

13. **Can workflows be created programmatically?**
    Yes. Because workflows are JSON, you can generate, modify, and version them programmatically via your APIs.

14. **How many nodes can the canvas handle?**
    For most workflow editors - up to a few hundred nodes - no special optimization is needed. Complex automation diagrams work well up to approximately 500 nodes.

    Performance depends on node complexity, edge count, routing strategy, and browser capability.

15. **Does Workflow Builder send data to external servers?**
    The editor does not. It runs entirely in your application, collects no telemetry, and sends no workflow data to any external server.

    When you also run workflows, it depends on your setup. Data stays on your infrastructure when Temporal is self-hosted, the AI model runs inside your network, and the AI Agent's web search is off. With Temporal Cloud or an external model, run data goes to those services.

    The editor alone, or a fully self-hosted setup, is suitable for environments with strict data residency requirements - healthcare, finance, government.

16. **Can the canvas, nodes, and panels be used independently?**
    Yes. Workflow Builder is built as a set of composable React components, not a monolithic application. You can use the canvas with your own sidebar, replace the properties panel with a custom implementation, or embed only specific components into an existing layout.

    Since you have the source code, you control which parts to use and which to replace. The plugin architecture provides defined extension points without requiring you to modify core components.

17. **What do we need to develop ourselves?**
    Workflow Builder handles the visual editor, and the `@workflowbuilder/temporal` plugin runs what people draw, with retries and timeouts per node type. You are responsible for scheduling, billing and limits, permissions logic, and AI calls and integrations.

## Updates and Versioning

18. **What happens when a new major version is released?**
    Nothing changes until you upgrade. If you install the SDK from npm, you choose when to bump the dependency; follow the [changelog](https://github.com/synergycodes/workflowbuilder/blob/main/packages/sdk/CHANGELOG.md) and the [upgrade guide](/get-started/upgrade-to-4/) for breaking changes. If you maintain a fork of the source, review and merge upstream changes at your own pace.

19. **How do I prevent users from breaking production workflows?**
    Workflow Builder gives you the building blocks; safeguards are implemented on your side. Common patterns teams use:
    - Draft vs production environments
    - Workflow locking and versioning
    - Role-based permissions controlling who can edit or publish
    - Backend validation before execution

    Because you own the source code and the execution layer, you decide which guardrails fit your product.

## Licensing

20. **What types of licenses do you offer?**
    Workflow Builder is available under two licensing models. Full ownership - OSS or perpetual license.
    - **Community Edition** - open source under the Apache 2.0 license, which allows commercial use.
    - **Enterprise Edition** - a production-ready, fully supported version built for organizations that need reliability, performance, and long-term scalability. Includes advanced features, dedicated support, customization options, and integration paths for real-world systems.

    This allows teams to start with the open-source edition and upgrade when their product requires advanced capabilities or enterprise support.

21. **Do we own the source code?**
    Yes. You can modify, extend, and maintain it.

22. **Is pricing subscription-based or one-time?**
    Enterprise is a one-time license fee (EUR 6,990). Community is free under Apache 2.0.

23. **Are there any usage limits or revenue sharing?**
    No built-in limits. No revenue sharing.

24. **Can we resell Workflow Builder as part of our SaaS?**
    Yes, under the commercial license.

25. **Is there a free trial or demo?**
    Yes — [open the live demo](https://app.workflowbuilder.io) to try it in your browser, or [contact us](https://www.workflowbuilder.io/contact) for a guided walkthrough.

## See also

- [What is Workflow Builder?](/overview/) - what Workflow Builder is and who embeds it
- [Quick Start: Standalone App](/get-started/quick-start/standalone-app/) - run Workflow Builder as a self-hosted React app
- [Plugins](/plugins/) - optional plugins that extend Workflow Builder
