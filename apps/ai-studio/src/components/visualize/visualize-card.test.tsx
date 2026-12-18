import { useStore } from '@workflowbuilder/sdk';
import type { WorkflowBuilderEdge, WorkflowBuilderNode } from '@workflowbuilder/sdk';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { delayNodeType } from '../../nodes/delay';
import { resetExecution, useExecutionStore } from '../../stores/use-execution-store';
import { VisualizeCard } from './visualize-card';

const adaptVisualization = vi.hoisted(() => vi.fn(async (content: string) => content));
vi.mock('../../utils/adapt-visualization', () => ({ adaptVisualization }));

const REPORT = 'The report text';

const node = (id: string, type: string) => ({ id, position: { x: 0, y: 0 }, data: { type, properties: {} } });
const edge = (source: string, target: string) => ({ id: `${source}-${target}`, source, target });

describe('VisualizeCard', () => {
  let container: HTMLDivElement;
  let root: ReturnType<typeof createRoot>;

  beforeEach(() => {
    resetExecution();
    adaptVisualization.mockClear();
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  async function renderAfterRun(nodes: ReturnType<typeof node>[], edges: ReturnType<typeof edge>[]) {
    useStore.setState({
      nodes: nodes as unknown as WorkflowBuilderNode[],
      edges: edges as unknown as WorkflowBuilderEdge[],
    });
    useExecutionStore.setState({
      nodeStates: {
        draft: { status: 'completed', output: { response: REPORT } },
        wait: { status: 'completed', output: { resolvedBy: 'timer' } },
        'wait-2': { status: 'completed', output: { resolvedBy: 'timer' } },
        vis: { status: 'completed' },
      },
    });
    await act(async () => root.render(<VisualizeCard props={{ nodeId: 'vis' }} />));
  }

  it('behind a Delay, shows the output of the step in front of the Delay and asks no model to adapt it', async () => {
    await renderAfterRun(
      [node('draft', 'ai-studio/ai-agent'), node('wait', delayNodeType), node('vis', 'ai-studio/visualize')],
      [edge('draft', 'wait'), edge('wait', 'vis')],
    );

    expect(container.textContent).toContain(REPORT);
    expect(container.textContent).not.toContain('timer');
    expect(adaptVisualization).not.toHaveBeenCalled();
  });

  it('behind two Delays in a row, shows the output of the step in front of them', async () => {
    await renderAfterRun(
      [
        node('draft', 'ai-studio/ai-agent'),
        node('wait', delayNodeType),
        node('wait-2', delayNodeType),
        node('vis', 'ai-studio/visualize'),
      ],
      [edge('draft', 'wait'), edge('wait', 'wait-2'), edge('wait-2', 'vis')],
    );

    expect(container.textContent).toContain(REPORT);
  });

  it('behind a Delay that several steps lead into, shows the first one’s output, as with no Delay', async () => {
    await renderAfterRun(
      [
        node('draft', 'ai-studio/ai-agent'),
        node('other', 'ai-studio/ai-agent'),
        node('wait', delayNodeType),
        node('vis', 'ai-studio/visualize'),
      ],
      [edge('draft', 'wait'), edge('other', 'wait'), edge('wait', 'vis')],
    );

    expect(container.textContent).toContain(REPORT);
  });

  it('behind Delays in a loop with nothing else in front, shows the empty state', async () => {
    await renderAfterRun(
      [node('wait', delayNodeType), node('wait-2', delayNodeType), node('vis', 'ai-studio/visualize')],
      [edge('wait', 'wait-2'), edge('wait-2', 'wait'), edge('wait-2', 'vis')],
    );

    expect(container.textContent).toContain('The visualization appears here after you run the workflow.');
  });

  it('right behind a step, shows that step’s output', async () => {
    await renderAfterRun(
      [node('draft', 'ai-studio/ai-agent'), node('vis', 'ai-studio/visualize')],
      [edge('draft', 'vis')],
    );

    expect(container.textContent).toContain(REPORT);
  });
});
