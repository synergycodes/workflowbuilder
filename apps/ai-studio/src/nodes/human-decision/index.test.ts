import { describe, expect, it } from 'vitest';

import type { DeadlineExpiry, Decision } from '@workflow-builder/types/workflow-execution/decision-request';

import { humanDecisionNodeType, humanDecisionPaletteItem } from '.';
import { aiStudioNodeTypes } from '../../data/node-types';
import { EXPIRED_PORT } from '../../utils/human-decision/deadline';

describe('humanDecisionPaletteItem', () => {
  it('is registered in the AI Studio palette exactly once, under the type the template is keyed by', () => {
    const items = aiStudioNodeTypes.flatMap((entry) => ('groupItems' in entry ? entry.groupItems : [entry]));
    const registered = items.filter((item) => item.type === humanDecisionNodeType);

    expect(registered).toEqual([humanDecisionPaletteItem]);
  });

  it('offers the variable picker every field a recorded decision can carry', () => {
    const recorded = {
      action: 'reject',
      effect: 'reject',
      edits: {},
      reason: '',
      comment: '',
      resolvedBy: 'human',
    } satisfies Required<Decision>;
    const { outputSchema } = humanDecisionPaletteItem;

    expect(outputSchema?.type).toBe('default');
    const settled = outputSchema?.type === 'default' ? outputSchema.bySourceHandleType?.settled : undefined;
    // The SDK offers no variables from a schema without `type: 'object'`, and the type does not require it.
    expect(settled?.type).toBe('object');
    expect(Object.keys(settled?.properties ?? {}).sort()).toEqual(Object.keys(recorded).sort());
  });

  it('offers on the Expired output the fields a deadline expiry carries', () => {
    const expiry = { expired: true, resolvedBy: 'timer' } satisfies Required<DeadlineExpiry>;
    const { outputSchema } = humanDecisionPaletteItem;

    const expired = outputSchema?.type === 'default' ? outputSchema.bySourceHandle?.[EXPIRED_PORT] : undefined;
    expect(expired?.type).toBe('object');
    expect(Object.keys(expired?.properties ?? {}).sort()).toEqual(Object.keys(expiry).sort());
  });
});
