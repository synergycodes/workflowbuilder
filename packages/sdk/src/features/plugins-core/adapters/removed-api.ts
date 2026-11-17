// A Map, not a record: a slot named `constructor` would otherwise resolve off `Object.prototype`.
const REMOVED_SLOTS = new Map<string, string>([
  [
    'OptionalAppBarTools',
    'Render <EditorHeaderToolsContent> instead; builtInControls={{ save: false }} hides the Save button, and autoSave: false in integration stops the automatic saves, which run from <WorkflowBuilder.Root>.',
  ],
  ['OptionalAppBarControls', 'Render <EditorHeaderControlsContent> instead.'],
  ['OptionalFooterContent', 'Render <PaletteFooterContent> instead.'],
  [
    'ProjectSelection',
    'Add menu items with <WorkflowMenuItem>, and hide Settings, renaming or the title with the builtInControls keys settings, workflowRename, workflowName and folderName. An own title reads useWorkflowBuilderState().workflowName and uses setWorkflowName and openSettings from useWorkflowBuilderActions().',
  ],
]);

const RENAMED_SLOTS = new Map<string, { slot: string; propsType: string }>([
  ['PropertiesBar', { slot: 'PropertiesPanel', propsType: 'WorkflowBuilderPropertiesPanelProps' }],
  ['DiagramContainer', { slot: 'Canvas', propsType: 'WorkflowBuilderCanvasProps' }],
]);

const UPGRADE_GUIDE = 'https://www.workflowbuilder.io/docs/get-started/upgrade-to-4/';
export const RENAMED_NAMES_SECTION = `${UPGRADE_GUIDE}#renamed-names`;
export const REMOVED_SLOTS_SECTION = `${UPGRADE_GUIDE}#removed-slots-and-props`;

const REMOVED_FUNCTIONS = new Map<string, string>([
  ['getControlsDotsItems', 'Add items with <WorkflowMenuItem> and hide Export and Import with builtInControls.'],
]);

/** Warns, naming the replacement, and returns `true` when 4.0 removed or renamed the slot. */
export function warnIfRemovedSlot(slot: string): boolean {
  const renamed = RENAMED_SLOTS.get(slot);
  if (renamed !== undefined) {
    console.warn(
      `[@workflowbuilder/sdk] The '${slot}' slot was renamed to '${renamed.slot}' in 4.0, so this decorator is ignored. Register it on '${renamed.slot}', typed with ${renamed.propsType}. See ${RENAMED_NAMES_SECTION}`,
    );
    return true;
  }

  const replacement = REMOVED_SLOTS.get(slot);
  if (replacement === undefined) return false;
  console.warn(
    `[@workflowbuilder/sdk] The '${slot}' slot was removed in 4.0, so this decorator renders nothing. ${replacement} See ${REMOVED_SLOTS_SECTION}`,
  );
  return true;
}

/** Warns, naming the replacement, and returns `true` when 4.0 removed the function decorator. */
export function warnIfRemovedFunction(functionName: string): boolean {
  const replacement = REMOVED_FUNCTIONS.get(functionName);
  if (replacement === undefined) return false;
  console.warn(
    `[@workflowbuilder/sdk] The '${functionName}' function decorator was removed in 4.0, so this decorator never runs. ${replacement} See ${REMOVED_SLOTS_SECTION}`,
  );
  return true;
}

export function removedPropertyWarning(property: string, component: string, replacement: string): string {
  return `[@workflowbuilder/sdk] ${property} was removed from ${component} in 4.0 and is ignored. Render <${replacement}> instead. See ${REMOVED_SLOTS_SECTION}`;
}
