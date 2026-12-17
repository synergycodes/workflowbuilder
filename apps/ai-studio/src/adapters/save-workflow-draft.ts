import type { OnSaveExternal, OnSaveParams } from '@workflowbuilder/sdk';

import { BACKEND_URL } from '../config';
import { addNotice } from '../stores/use-notices-store';

// Browsers refuse a keepalive request whose body reaches 64 KiB. A larger draft goes without it: it still
// saves while the page is up, and on close the last autosave stands.
const KEEPALIVE_BODY_LIMIT = 64 * 1024;

function patchDraft(workflowId: string, nodes: unknown[], edges: unknown[]): Promise<Response> {
  const body = JSON.stringify({ draftJson: { nodes, edges } });
  return fetch(`${BACKEND_URL}/api/workflows/${workflowId}/draft`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body,
    keepalive: new TextEncoder().encode(body).byteLength < KEEPALIVE_BODY_LIMIT,
  });
}

/** The editor's save callback for the link's workflow: Save, autosave, Run and the save on close all land here. */
export function saveDraftOf(workflowId: string): OnSaveExternal {
  return async ({ nodes, edges }, params) => {
    let response: Response;
    try {
      response = await patchDraft(workflowId, nodes, edges);
    } catch {
      return failed(params, 'the server did not answer');
    }
    if (!response.ok) {
      return failed(params, `the server answered ${response.status}`);
    }

    return 'success';
  };
}

// The SDK's error snackbar names no reason and is skipped for an autosave, so every failure gives one here.
function failed(params: OnSaveParams | undefined, reason: string): never {
  addNotice(
    `The workflow draft could not be saved${params?.isAutoSave ? ' automatically' : ''}: ${reason}.`,
    'critical',
  );

  throw new Error(`The workflow draft could not be saved: ${reason}.`);
}
