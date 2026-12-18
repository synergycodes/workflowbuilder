// Structural validation of the editor snapshot at the HTTP boundary. `data.properties` is
// opaque except for the reserved `decisionRequest` key and a Delay's `after`: of a product's node
// types the backend knows only the Delay, so any other unknown type fails at runtime as `node_failed`, not here.
import { z } from 'zod';

import { isDeadlineAfter } from '@workflow-builder/execution-core';

import { type DecisionIssueCode, decisionIssue } from '../decision/decision-issues';
import { deadlineIssues, decisionRequestSchema } from '../decision/decision-request-schema';
import { type UnresolvedSourceReason, proposalSourceResolver } from '../decision/proposal-source';
import { DELAY_NODE_TYPE } from '../delay/delay-node';
import { rejectingOwnProtoKey } from '../schema/own-proto-key';

const frontendNodeSchema = z.object({
  id: z.string(),
  data: z.object({
    type: z.string(),
    // The editor's entrypoint flag. Declared here because zod strips whatever
    // it is not told about, and the runner needs it to pick the node a run
    // starts from. The editor's node kind (`start-node`, `node`, ...) is a
    // rendering detail and deliberately not read here.
    isStartNode: z.boolean().optional(),
    properties: z.looseObject({ decisionRequest: decisionRequestSchema.optional() }).optional(),
  }),
});

const frontendEdgeSchema = z.object({
  id: z.string(),
  source: z.string(),
  target: z.string(),
  sourceHandle: z.string().nullable().optional(),
});

const SOURCE_ISSUE_BY_REASON = {
  node_without_decision_request: 'source_node_without_decision_request',
  explicit_source_not_a_predecessor: 'source_not_a_predecessor',
  no_predecessor: 'source_missing',
  ambiguous_predecessor: 'source_ambiguous',
} as const satisfies Record<UnresolvedSourceReason, DecisionIssueCode>;

export const workflowSnapshotSchema = rejectingOwnProtoKey(
  z
    .object({
      nodes: z.array(frontendNodeSchema),
      edges: z.array(frontendEdgeSchema),
    })
    .superRefine((snapshot, context) => {
      const nodes = snapshot.nodes.map((node) => ({
        id: node.id,
        type: node.data.type,
        decisionRequest: node.data.properties?.decisionRequest,
      }));
      const edges = snapshot.edges.map((edge) => ({ sourceNodeId: edge.source, targetNodeId: edge.target }));
      const resolveProposalSource = proposalSourceResolver(nodes, edges);
      // The first node of a repeated id wins, as in the resolver.
      const decidingIds = new Set<string>();
      const seenIds = new Set<string>();
      for (const candidate of nodes) {
        if (seenIds.has(candidate.id)) continue;
        seenIds.add(candidate.id);
        if (candidate.decisionRequest !== undefined) decidingIds.add(candidate.id);
      }

      for (const [index, node] of snapshot.nodes.entries()) {
        const request = node.data.properties?.decisionRequest;
        if (request === undefined) continue;
        // 'continue' propagates a failure with no port, which lights every non-error edge: approve and reject alike.
        if (node.data.properties?.['errorPolicy'] === 'continue') {
          context.addIssue(
            decisionIssue('error_policy_continue', ['nodes', index, 'data', 'properties', 'errorPolicy']),
          );
        }
        const declaresRerun = request.actions.some((action) => action.effect === 'rerun-source');

        const path = ['nodes', index, 'data', 'properties', 'decisionRequest', 'proposalSourceNodeId'];
        const resolution = resolveProposalSource(node.id);
        if (resolution.error !== undefined) {
          context.addIssue(decisionIssue(SOURCE_ISSUE_BY_REASON[resolution.error], path, request.proposalSourceNodeId));
          continue;
        }
        if (declaresRerun && decidingIds.has(resolution.sourceNodeId)) {
          context.addIssue(decisionIssue('source_has_decision_request', path, resolution.sourceNodeId));
        }
      }
    }),
);

// What publish and execute let in. The deadline's cross-field rules and the Delay's rules live here and not in the
// shape, which the decision and due-time routes re-read stored runs with.
export const admittedSnapshotSchema = workflowSnapshotSchema.superRefine((snapshot, context) => {
  for (const [index, node] of snapshot.nodes.entries()) {
    const properties = node.data.properties;
    const propertiesPath = ['nodes', index, 'data', 'properties'];
    if (node.data.type === DELAY_NODE_TYPE) {
      const after = properties?.['after'];
      if (typeof after !== 'string' || !isDeadlineAfter(after)) {
        context.addIssue(decisionIssue('deadline_format', [...propertiesPath, 'after']));
      }
      if (properties?.decisionRequest !== undefined) {
        context.addIssue(decisionIssue('delay_with_decision_request', [...propertiesPath, 'decisionRequest']));
      }
    }

    const request = properties?.decisionRequest;
    if (request === undefined) continue;
    for (const issue of deadlineIssues(request, [...propertiesPath, 'decisionRequest'])) {
      context.addIssue(issue);
    }
  }
});

export type WorkflowSnapshot = z.infer<typeof workflowSnapshotSchema>;
