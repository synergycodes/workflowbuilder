import { PaletteFooterContent, WorkflowBuilder } from '@workflowbuilder/sdk';
import { Select } from '@workflowbuilder/ui';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';

import './host.css';
import '@workflowbuilder/sdk/style.css';

const regions = [
  { label: 'Europe', value: 'eu' },
  { label: 'United States', value: 'us' },
];

// The Select comes from the separately installed @workflowbuilder/ui, not from the copy bundled in the SDK.
function App() {
  return (
    <WorkflowBuilder.Root name="Package consumer">
      <WorkflowBuilder.DefaultLayout />
      <PaletteFooterContent>
        <Select label="Region" items={regions} defaultValue="eu" />
      </PaletteFooterContent>
    </WorkflowBuilder.Root>
  );
}

createRoot(document.querySelector('#root') as HTMLElement).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
