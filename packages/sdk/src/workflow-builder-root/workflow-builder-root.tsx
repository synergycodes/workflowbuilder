import { ReactFlowProvider } from '@xyflow/react';
import { useLayoutEffect, useRef } from 'react';

import { registerPluginTranslation } from '../features/plugins-core/adapters/adapter-i18n';

import { setAppBarBranding } from '../data/app-bar-branding';
import { setCustomEdgeTemplates } from '../data/edge-templates';
import { setCustomNodeTemplates } from '../data/node-templates';
import { setCustomPaletteNodes } from '../data/palette';
import { setIsValidConnection, setReactFlowProps } from '../data/react-flow-config';
import { setCustomTemplates } from '../data/templates';
import { EdgeEndpointContext } from '../features/diagram/edges/edge-endpoint-context';
import { RuntimeIntegrationWrapper } from '../features/integration/components/runtime-integration-wrapper';
import { resetIntegrationStore } from '../features/integration/stores/use-integration-store';
import { registerCustomCells, registerCustomRenderers } from '../features/json-form/extension-registry';
import { resetModalStore } from '../features/modals/stores/use-modal-store';
import { UiExtensionProvider } from '../features/ui-extensions/ui-extension-context';
import { useWarnOnce } from '../features/ui-extensions/use-warn-once';
import { setControlledTheme } from '../hooks/theme';
import { setRegisteredIcons } from '../icon/icon-registry';
import { loadNodeDefinitions } from '../store/slices/palette/actions';
import { resetWorkflowStore } from '../store/store';
import { defaultOnLoad } from './default-on-load';
import { resolveIntegration } from './resolve-integration';
import { RootShell } from './root-shell';
import type {
  WorkflowBuilderJsonFormConfig,
  WorkflowBuilderPlugin,
  WorkflowBuilderRootProps,
} from './workflow-builder-root.types';

/**
 * Top-level component that wires up the Workflow Builder editor. Resets the
 * editor store on mount, provides the integration wrapper, ReactFlow context
 * and global overlay (snackbar, loader, plugin hooks), and renders either the
 * supplied children or `<DefaultLayout />` as a fallback.
 *
 * @example Hello world
 * ```tsx
 * import { WorkflowBuilder } from '@workflowbuilder/sdk';
 *
 * export function App() {
 *   return <WorkflowBuilder.Root nodeTypes={myNodeTypes} />;
 * }
 * ```
 *
 * @example Custom layout
 * The canvas fills the element around it, so the layout has to give that element a height.
 * ```tsx
 * <WorkflowBuilder.Root nodeTypes={myNodeTypes}>
 *   <div className="editor-layout">
 *     <header><WorkflowBuilder.EditorHeader /></header>
 *     <aside><WorkflowBuilder.Palette /></aside>
 *     <main><WorkflowBuilder.Canvas /></main>
 *     <aside><WorkflowBuilder.PropertiesPanel /></aside>
 *   </div>
 * </WorkflowBuilder.Root>
 * ```
 * ```css
 * .editor-layout {
 *   display: grid;
 *   grid-template:
 *     'header header header' auto
 *     'palette canvas properties' minmax(0, 1fr) / auto 1fr auto;
 *   height: 100%;
 * }
 * .editor-layout > * { min-height: 0; }
 * .editor-layout > header { grid-area: header; }
 * .editor-layout > aside:first-of-type { grid-area: palette; }
 * .editor-layout > main { grid-area: canvas; }
 * .editor-layout > aside:last-of-type { grid-area: properties; }
 * ```
 *
 * @category Core
 */
export function WorkflowBuilderRoot({
  nodeTypes,
  nodeTemplates,
  edgeTemplates,
  diagramTemplates,
  plugins,
  jsonForm,
  integration,
  onLoad,
  name,
  logo,
  logoHref,
  layoutDirection,
  icons,
  initialNodes,
  initialEdges,
  isValidConnection,
  reactFlowProps,
  theme,
  onThemeChange,
  builtInControls,
  edgeEndpoint = 'none',
  children,
}: WorkflowBuilderRootProps) {
  // Plugin / JsonForms boot — run once per Root lifetime on the first render
  // (synchronous, before children mount). `useRef` is explicit "did init"
  // bookkeeping; preferred over a lazy `useState(() => { …; return null })`
  // because we hold no state, just a one-shot guard.
  //
  // Strict mode in dev calls function components twice on first mount; the
  // registry APIs deduplicate by `name`, so a second call is a no-op.
  const booted = useRef(false);
  if (!booted.current) {
    booted.current = true;
    bootPluginsAndExtensions(plugins, jsonForm);
  }

  // Reset the global store to its initial state on each fresh mount, so a new
  // Root starts with a clean editor — preserving the documented "sequential
  // workflows" contract (mount → save → unmount → mount next) now that the
  // store is a persistent module-level singleton rather than created per Root.
  //
  // Why `useLayoutEffect` (not render body, not `useEffect`):
  //   - Render body is out: `resetWorkflowStore` calls `useStore.setState`,
  //     which notifies subscribers; doing that during render risks React's
  //     "cannot update a component while rendering a different component" path
  //     for any external `useStore` subscriber (the store is global now).
  //   - `useEffect` is out: passive effects fire children-first, so a
  //     descendant's mount `useEffect` would run BEFORE a Root-level
  //     `useEffect`, and the reset would wipe whatever it wrote to the store.
  //     Layout effects fire before any passive effect, so a Root
  //     `useLayoutEffect` reset is guaranteed to precede `loadData`.
  //
  // Empty deps → mount-only: a re-render must NOT reset (that would discard
  // user edits); a true unmount → remount gets a fresh reset, which is exactly
  // the sequential-workflow behavior we want.
  useLayoutEffect(() => {
    resetWorkflowStore();
    resetIntegrationStore();
    loadNodeDefinitions();
    return resetModalStore;
  }, []);

  useWarnOnce(
    !!theme && !onThemeChange && builtInControls?.themeToggle !== false,
    '[@workflowbuilder/sdk] `theme` is set without `onThemeChange`, so the theme toggle does nothing. Pass `onThemeChange` to follow it, or hide the toggle with `builtInControls={{ themeToggle: false }}`.',
  );

  // Latest callback in a ref: hosts often pass an inline function, which must not re-run the effect.
  const onThemeChangeRef = useRef(onThemeChange);
  useLayoutEffect(() => {
    onThemeChangeRef.current = onThemeChange;
  });

  // setControlledTheme notifies subscribers, so it runs in a layout effect, never during render.
  useLayoutEffect(() => {
    setControlledTheme(theme ?? null, (nextTheme) => onThemeChangeRef.current?.(nextTheme));
  }, [theme]);

  useLayoutEffect(() => () => setControlledTheme(null, null), []);

  // Runtime config — write the latest prop values into module-level holders
  // synchronously in render, NOT in `useEffect`. Children read the holders
  // during their own first render (e.g. the palette resolver), so an effect
  // would land one tick too late.
  //
  // The writes are safe in render body because:
  //   - both setters are plain assignments to module-level variables; they
  //     don't notify subscribers and don't trigger re-renders;
  //   - they're idempotent — re-assigning the same reference is a no-op;
  //   - strict mode renders this twice; both runs write the same value.
  //
  // Red flags that would break this:
  //   - a setter starting to notify subscribers → potential render loop;
  //   - consumers passing unstable references (e.g. `nodeTypes={[...]}`
  //     literal in the parent's render) → identity flap every render.
  //     Today all consumers pass stable top-level arrays.
  setCustomPaletteNodes(nodeTypes ?? null);
  setCustomTemplates(diagramTemplates ?? null);
  setCustomNodeTemplates(nodeTemplates ?? null);
  setCustomEdgeTemplates(edgeTemplates ?? null);
  setIsValidConnection(isValidConnection ?? null);
  setReactFlowProps(reactFlowProps ?? null);
  setAppBarBranding({ logo, logoHref });
  setRegisteredIcons(icons ?? null);

  const { strategy, endpoints, onDataSave, autoSave } = resolveIntegration(integration);

  return (
    <UiExtensionProvider>
      <RuntimeIntegrationWrapper
        strategy={strategy}
        endpoints={endpoints}
        onDataSave={onDataSave}
        autoSave={autoSave}
        onLoad={onLoad ?? defaultOnLoad}
        name={name}
        layoutDirection={layoutDirection}
        nodes={initialNodes}
        edges={initialEdges}
      >
        <ReactFlowProvider>
          <EdgeEndpointContext.Provider value={edgeEndpoint}>
            <RootShell theme={theme} builtInControls={builtInControls}>
              {children}
            </RootShell>
          </EdgeEndpointContext.Provider>
        </ReactFlowProvider>
      </RuntimeIntegrationWrapper>
    </UiExtensionProvider>
  );
}

function bootPluginsAndExtensions(
  plugins: WorkflowBuilderPlugin[] | undefined,
  jsonForm: WorkflowBuilderJsonFormConfig | undefined,
): void {
  if (plugins) {
    for (const plugin of plugins) plugin();
  }
  if (jsonForm?.renderers?.length) registerCustomRenderers(jsonForm.renderers);
  if (jsonForm?.cells?.length) registerCustomCells(jsonForm.cells);
  if (jsonForm?.translations) registerPluginTranslation(jsonForm.translations);
}
