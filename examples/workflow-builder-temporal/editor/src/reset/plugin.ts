import { registerComponentDecorator } from '@workflowbuilder/sdk';

import './reset.css';

import { ResetButton } from './reset-button';

export function resetPlugin(): void {
  registerComponentDecorator('OptionalAppChildren', { content: ResetButton, name: 'reset-diagram' });
}
