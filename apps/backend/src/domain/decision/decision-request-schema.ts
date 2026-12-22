import { z } from 'zod';

import { isDeadlineAfter } from '@workflow-builder/execution-core';
import { DECLARABLE_DECISION_EFFECTS } from '@workflow-builder/types/workflow-execution/decision-request';

import { rejectingOwnProtoKey } from '../schema/own-proto-key';
import { decisionIssue, decisionRefinement } from './decision-issues';

const deadlineAfterSchema = z.string().refine(isDeadlineAfter, decisionRefinement('deadline_format'));

function isNotBlank(text: string): boolean {
  return text.trim().length > 0;
}

// A port is the id of a handle on one canvas, so it has no default. 'errorRoute' is the
// handle the runner reserves for the error policy.
const portSchema = z
  .string()
  .refine(isNotBlank, decisionRefinement('port_empty'))
  .refine((port) => port !== 'errorRoute', decisionRefinement('port_reserved'));

const actionBase = {
  name: z.string().refine(isNotBlank, decisionRefinement('name_empty')),
  label: z.string().refine(isNotBlank, decisionRefinement('label_empty')),
};

const resumeActionSchema = z.looseObject({
  ...actionBase,
  effect: z.literal('resume'),
  port: portSchema,
  reasonRequired: z.boolean().default(false),
});

const rejectActionSchema = z.looseObject({
  ...actionBase,
  effect: z.literal('reject'),
  port: portSchema,
  reasonRequired: z.boolean().default(false),
});

const rerunSourceActionSchema = z.looseObject({
  ...actionBase,
  effect: z.literal('rerun-source'),
  maxIterations: z.int().min(1).default(3),
  // Refused on the field, not the object, so the issue survives a structural failure beside it.
  port: z
    .unknown()
    .optional()
    .refine((port) => port === undefined, decisionRefinement('port_not_allowed')),
});

// The effect picks the member that parses the rest, so it is checked on its own first: a
// union that finds no member cannot name what was wrong, and a client needs the name.
const declaredEffect = z.unknown().superRefine((action, context) => {
  if (typeof action !== 'object' || action === null || Array.isArray(action)) return;
  const effect = (action as { effect?: unknown }).effect;
  if (typeof effect === 'string' && (DECLARABLE_DECISION_EFFECTS as readonly string[]).includes(effect)) return;
  // Aborting, as the union's own failure was: the request-level rules must not go on to
  // report a missing resume action for an action that never parsed.
  context.addIssue({
    ...decisionIssue('unknown_effect', ['effect'], DECLARABLE_DECISION_EFFECTS.join(', ')),
    continue: false,
  });
});

const decisionActionSchema = declaredEffect.pipe(
  z.discriminatedUnion('effect', [resumeActionSchema, rejectActionSchema, rerunSourceActionSchema]),
);

const formPropertySchema = z.looseObject({
  type: z.union([z.string(), z.array(z.string())]).optional(),
  readOnly: z.boolean().optional(),
  'x-pii': z.boolean().optional(),
});

// Shape only.
const formSchema = z
  .looseObject({
    type: z.literal('object'),
    properties: z.record(z.string(), formPropertySchema),
    required: z.array(z.string()).optional(),
  })
  .superRefine((form, context) => {
    for (const [index, name] of (form.required ?? []).entries()) {
      if (!Object.hasOwn(form.properties, name)) {
        context.addIssue(decisionIssue('required_field_undeclared', ['required', index], name));
      }
    }
  });

const deadlineSchema = z.looseObject({
  after: deadlineAfterSchema,
  policy: z
    .string()
    .refine((policy) => policy === 'reject' || policy === 'route', decisionRefinement('deadline_policy')),
  port: portSchema.optional(),
});

// Guarded on its own, not only through `workflowSnapshotSchema`: every level below is a
// loose object, so a caller parsing raw JSON with this export would inherit a request no
// schema checked. `../schema/own-proto-key.ts` says why a loose object needs that.
export const decisionRequestSchema = rejectingOwnProtoKey(
  z
    .looseObject({
      version: z.literal(1),
      actions: z
        .array(decisionActionSchema)
        .refine((actions) => actions.length > 0, decisionRefinement('actions_empty')),
      schema: formSchema,
      uiSchema: z.record(z.string(), z.unknown()).optional(),
      proposalSourceNodeId: z.string().optional(),
      deadline: deadlineSchema.optional(),
    })
    .superRefine((request, context) => {
      const seenNames = new Set<string>();
      const seenSingleEffects = new Set<string>();
      const seenPorts = new Set<string>();

      for (const [index, action] of request.actions.entries()) {
        if (seenNames.has(action.name)) {
          context.addIssue(decisionIssue('duplicate_action_name', ['actions', index, 'name'], action.name));
        }
        seenNames.add(action.name);

        if (action.effect !== 'resume') {
          if (seenSingleEffects.has(action.effect)) {
            context.addIssue(decisionIssue('duplicate_effect', ['actions', index, 'effect'], action.effect));
          }
          seenSingleEffects.add(action.effect);
        }

        // A port refused on its own (blank or reserved) is not also reported as shared.
        if (action.effect !== 'rerun-source' && isNotBlank(action.port) && action.port !== 'errorRoute') {
          if (seenPorts.has(action.port)) {
            context.addIssue(decisionIssue('duplicate_port', ['actions', index, 'port'], action.port));
          }
          seenPorts.add(action.port);
        }
      }

      if (!request.actions.some((action) => action.effect === 'resume')) {
        context.addIssue(decisionIssue('resume_required', ['actions']));
      }
    }),
);

type DecisionRequestShape = z.infer<typeof decisionRequestSchema>;

function routedPorts(request: DecisionRequestShape): Set<string> {
  return new Set(
    request.actions.flatMap((action) =>
      action.effect !== 'rerun-source' && isNotBlank(action.port) && action.port !== 'errorRoute' ? [action.port] : [],
    ),
  );
}

// Publish and execute only, never in the shape: a stored run is read back with the shape, and publish once
// accepted a 'reject' deadline beside no reject action (decision-request.decision-log.md, decision 35).
export function deadlineIssues(request: DecisionRequestShape, path: PropertyKey[]) {
  const { deadline } = request;
  const issues: ReturnType<typeof decisionIssue>[] = [];
  if (deadline?.policy === 'route') {
    if (deadline.port === undefined) {
      issues.push(decisionIssue('deadline_port_required', [...path, 'deadline', 'port']));
    } else if (routedPorts(request).has(deadline.port)) {
      issues.push(decisionIssue('deadline_port_equals_action_port', [...path, 'deadline', 'port'], deadline.port));
    }
  }
  if (deadline?.policy === 'reject') {
    if (deadline.port !== undefined) {
      issues.push(decisionIssue('deadline_port_not_allowed', [...path, 'deadline', 'port']));
    }
    if (!request.actions.some((action) => action.effect === 'reject')) {
      issues.push(decisionIssue('deadline_reject_action_missing', [...path, 'deadline', 'policy']));
    }
  }
  return issues;
}
