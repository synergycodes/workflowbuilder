import type { SingleSelectedElement } from '../../use-single-selected-element';

type PropertiesBarSelection = Omit<PropertiesBarBaseProps, 'selection'> & {
  selection: SingleSelectedElement;
};

type PropertiesBarTab = {
  label: string;
  value: string;
  components: PropertiesBarItem[];
};

type PropertiesBarBaseProps = {
  selection: SingleSelectedElement | null;
  selectedTab: string;
};

export type PropertiesBarItem = {
  when: (props: PropertiesBarSelection) => boolean;
  component: (props: PropertiesBarSelection) => React.ReactNode;
};

/**
 * Props the built-in properties panel passes to a decorator on the `'PropertiesPanel'` slot.
 * `<WorkflowBuilder.PropertiesPanel />` itself takes no props.
 *
 * They carry localized labels (`headerLabel`, `deleteNodeLabel`,
 * `deleteEdgeLabel`), the active tab + change handler, and an optional
 * `tabs` array for extra tabs alongside the default "Properties" tab.
 * The Delete button shows only with `onDeleteClick`; a decorator on the
 * `'PropertiesPanel'` slot that sets it to `undefined` removes the button.
 * In read-only mode the button is disabled and `onDeleteClick` is not called.
 *
 * The header shows the selected node's icon, label and type label, or the
 * selected edge's icon, label and "Link".
 *
 * @category Components
 */
export type WorkflowBuilderPropertiesPanelProps = PropertiesBarBaseProps & {
  /** Header text while nothing is selected; a selected node or edge shows its own heading instead. */
  headerLabel: string;
  deleteNodeLabel: string;
  deleteEdgeLabel: string;
  tabs?: PropertiesBarTab[];
  onTabChange: (tab: string) => void;
  onDeleteClick?: () => void;
};
