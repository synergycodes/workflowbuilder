import { registerComponentDecorator } from '@workflowbuilder/sdk';

import './execution.css';

import { NodeRunMarker } from './node-markers';
import { RunButton } from './run-button';
import { RunPanel } from './run-panel';

export function executionPlugin(): void {
  registerComponentDecorator('OptionalAppChildren', { content: RunButton, name: 'run-on-temporal' });
  registerComponentDecorator('OptionalAppChildren', { content: RunPanel, name: 'run-panel' });
  registerComponentDecorator('OptionalNodeContent', { content: NodeRunMarker, place: 'after', name: 'run-markers' });
}
