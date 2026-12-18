import type { NodeOutputSchema } from '@workflowbuilder/sdk';

export const outputSchema: NodeOutputSchema = {
  type: 'default',
  bySourceHandleType: {
    settled: {
      type: 'object',
      properties: {
        status: {
          type: 'string',
          title: 'Status',
          description: 'Execution status: success, failure, or skipped',
        },
        result: {
          type: 'object',
          title: 'Result',
          description: 'The data returned by the action',
        },
        errorMessage: {
          type: 'string',
          title: 'Error Message',
          description: 'Error details if the action failed',
        },
      },
    },
  },
};
