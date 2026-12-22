import { describe, expect, expectTypeOf, it } from 'vitest';
import type { z } from 'zod';

import {
  DECLARABLE_DECISION_EFFECTS,
  type DecisionRequest,
} from '@workflow-builder/types/workflow-execution/decision-request';

import { type DecisionIssueCode, decisionIssueMessage, decisionIssueOf } from './decision-issues';
import { decisionRequestSchema } from './decision-request-schema';

const approve = { name: 'approve', label: 'Approve', effect: 'resume', port: 'approved' };
const reject = { name: 'reject', label: 'Reject', effect: 'reject', port: 'rejected', reasonRequired: false };
const askAgain = { name: 'ask-again', label: 'Ask again', effect: 'rerun-source', maxIterations: 3 };
const hold = { name: 'hold', label: 'Put on hold', effect: 'resume', port: 'held' };

const refundForm = {
  type: 'object',
  properties: {
    orderDate: { type: 'string', title: 'Order date', readOnly: true },
    customerEmail: { type: 'string', title: 'Customer e-mail', readOnly: true, 'x-pii': true },
    refundAmount: { type: 'number', title: 'Refund amount' },
    emailDraft: { type: 'string', title: 'E-mail draft' },
  },
  required: ['refundAmount'],
};

// The refund story from the design workshop.
function workedExample() {
  return {
    version: 1,
    actions: [approve, reject, askAgain],
    schema: refundForm,
    uiSchema: { type: 'VerticalLayout', elements: [] },
    proposalSourceNodeId: 'source-1',
    deadline: { after: '3d', policy: 'route', port: 'expired' },
  };
}

function request(overrides: Record<string, unknown> = {}): unknown {
  return { ...workedExample(), ...overrides };
}

function issuesOf(input: unknown): { path: string; message: string; domain?: { issue: string; value?: string } }[] {
  const result = decisionRequestSchema.safeParse(input);
  return result.success
    ? []
    : result.error.issues.map((issue) => ({
        path: issue.path.join('.'),
        message: issue.message,
        domain: decisionIssueOf(issue),
      }));
}

const declarableEffects = DECLARABLE_DECISION_EFFECTS.join(', ');

describe('decisionRequestSchema', () => {
  it('accepts the refund worked example', () => {
    expect(decisionRequestSchema.safeParse(workedExample()).success).toBe(true);
  });

  it('accepts a minimal request: one resume action and an empty form', () => {
    const minimal = {
      version: 1,
      actions: [{ name: 'ok', label: 'OK', effect: 'resume', port: 'ok' }],
      schema: { type: 'object', properties: {} },
    };

    expect(decisionRequestSchema.safeParse(minimal).success).toBe(true);
  });

  it('accepts several resume actions, each on its own port, beside one reject and one rerun-source', () => {
    const parsed = decisionRequestSchema.parse(request({ actions: [approve, hold, reject, askAgain] }));

    expect(parsed.actions.map((action) => action.name)).toEqual(['approve', 'hold', 'reject', 'ask-again']);
  });

  // Shapes JsonForms 3.5.1 generates a control for. The parser reads none of their
  // keywords, so each has to reach the renderer exactly as authored.
  it.each([
    { shape: 'a list of type names', property: { type: ['string', 'null'] } },
    { shape: 'enum alone', property: { enum: ['open', 'closed'] } },
    { shape: 'a local $ref', property: { $ref: '#/$defs/money' } },
    { shape: 'anyOf alone', property: { anyOf: [{ type: 'string' }, { type: 'number' }] } },
    { shape: 'readOnly beside no type', property: { enum: ['open'], readOnly: true, 'x-pii': true } },
  ])('accepts a form property declared with $shape, untouched', ({ property }) => {
    const parsed = decisionRequestSchema.safeParse(
      request({ schema: { type: 'object', properties: { field: property } } }),
    );

    expect(parsed.success).toBe(true);
    expect(parsed.success ? parsed.data.schema['properties'] : undefined).toEqual({ field: property });
  });

  it.each([...DECLARABLE_DECISION_EFFECTS])('accepts a declared %s action', (effect) => {
    const declared = { resume: approve, reject, 'rerun-source': askAgain }[effect];
    const actions = effect === 'resume' ? [declared] : [approve, declared];

    const parsed = decisionRequestSchema.parse(request({ actions }));

    expect(parsed.actions.at(-1)?.effect).toBe(effect);
  });

  it('materialises the defaults for reasonRequired and maxIterations', () => {
    const parsed = decisionRequestSchema.parse(
      request({
        actions: [
          approve,
          { name: 'reject', label: 'Reject', effect: 'reject', port: 'rejected' },
          { name: 'ask-again', label: 'Ask again', effect: 'rerun-source' },
        ],
      }),
    );

    expect(parsed.actions).toEqual([{ ...approve, reasonRequired: false }, reject, askAgain]);
  });

  it('keeps reasonRequired on a resume action and defaults it to false', () => {
    const parsed = decisionRequestSchema.parse(request({ actions: [{ ...approve, reasonRequired: true }, hold] }));

    expect(parsed.actions[0]).toMatchObject({ reasonRequired: true });
    expect(parsed.actions[1]).toMatchObject({ reasonRequired: false });
  });

  it('keeps unknown keys at every level', () => {
    const input = {
      ...workedExample(),
      audience: 'finance',
      actions: [{ ...approve, icon: 'check' }],
      schema: {
        ...refundForm,
        $schema: 'https://json-schema.org/draft/2020-12/schema',
        properties: {
          ...refundForm.properties,
          customerEmail: { ...refundForm.properties.customerEmail, 'x-mask': 'email' },
        },
      },
      uiSchema: { type: 'VerticalLayout', elements: [{ type: 'Control', scope: '#/properties/refundAmount' }] },
      deadline: { after: '3d', policy: 'route', port: 'expired', warnAfter: '2d' },
    };

    const parsed = decisionRequestSchema.parse(input);

    expect(parsed).toMatchObject({
      audience: 'finance',
      actions: [{ icon: 'check' }],
      schema: {
        $schema: 'https://json-schema.org/draft/2020-12/schema',
        properties: { customerEmail: { title: 'Customer e-mail', 'x-mask': 'email' } },
      },
      uiSchema: input.uiSchema,
      deadline: { warnAfter: '2d' },
    });
  });

  it('accepts an explicit readOnly: false', () => {
    const schema = { type: 'object', properties: { amount: { type: 'number', readOnly: false } } };

    const parsed = decisionRequestSchema.parse(request({ schema }));

    expect(parsed.schema.properties['amount']).toEqual({ type: 'number', readOnly: false });
  });

  it.each(['100ms', '30s', '10m', '1.5h', '24h', '3d', '7d', '3652500d', '{{trigger.settings.waitDays}}d'])(
    'accepts a deadline of %s',
    (after) => {
      expect(decisionRequestSchema.safeParse(request({ deadline: { after, policy: 'reject' } })).success).toBe(true);
    },
  );

  it('accepts a request without deadline, uiSchema or proposalSourceNodeId', () => {
    const { version, actions, schema } = workedExample();

    expect(decisionRequestSchema.safeParse({ version, actions, schema }).success).toBe(true);
  });

  // `issue` names the dictionary entry expected at `path`; rows without one fail on zod's
  // own structural check.
  it.each<{ name: string; input: unknown; path: string; issue?: { code: DecisionIssueCode; value?: string } }>([
    { name: 'a version other than 1', input: request({ version: 2 }), path: 'version' },
    {
      name: 'an empty action list',
      input: request({ actions: [] }),
      path: 'actions',
      issue: { code: 'actions_empty' },
    },
    {
      name: 'a duplicate action name',
      input: request({ actions: [approve, { ...reject, name: 'approve' }] }),
      path: 'actions.1.name',
      issue: { code: 'duplicate_action_name', value: 'approve' },
    },
    {
      name: 'an effect outside the declarable set',
      input: request({ actions: [{ ...approve, effect: 'escalate' }] }),
      path: 'actions.0.effect',
      issue: { code: 'unknown_effect', value: declarableEffects },
    },
    {
      name: "a declared 'resume-with-edits'",
      input: request({ actions: [approve, { ...reject, effect: 'resume-with-edits' }] }),
      path: 'actions.1.effect',
      issue: { code: 'unknown_effect', value: declarableEffects },
    },
    {
      name: 'no resume action',
      input: request({ actions: [reject] }),
      path: 'actions',
      issue: { code: 'resume_required' },
    },
    {
      name: 'two resume actions sharing a port',
      input: request({ actions: [approve, { ...hold, port: 'approved' }] }),
      path: 'actions.1.port',
      issue: { code: 'duplicate_port', value: 'approved' },
    },
    {
      name: 'two reject actions',
      input: request({ actions: [approve, reject, { ...reject, name: 'decline' }] }),
      path: 'actions.2.effect',
      issue: { code: 'duplicate_effect', value: 'reject' },
    },
    {
      name: 'two rerun-source actions',
      input: request({ actions: [approve, askAgain, { ...askAgain, name: 'retry' }] }),
      path: 'actions.2.effect',
      issue: { code: 'duplicate_effect', value: 'rerun-source' },
    },
    {
      name: 'a whitespace-only action name',
      input: request({ actions: [{ ...approve, name: '  ' }] }),
      path: 'actions.0.name',
      issue: { code: 'name_empty' },
    },
    {
      name: 'a whitespace-only action label',
      input: request({ actions: [{ ...approve, label: ' ' }] }),
      path: 'actions.0.label',
      issue: { code: 'label_empty' },
    },
    {
      name: 'a whitespace-only resume port',
      input: request({ actions: [{ ...approve, port: '\t' }] }),
      path: 'actions.0.port',
      issue: { code: 'port_empty' },
    },
    {
      name: 'an empty action name',
      input: request({ actions: [{ ...approve, name: '' }] }),
      path: 'actions.0.name',
      issue: { code: 'name_empty' },
    },
    {
      name: 'an empty action label',
      input: request({ actions: [{ ...approve, label: '' }] }),
      path: 'actions.0.label',
      issue: { code: 'label_empty' },
    },
    {
      name: 'an empty resume port',
      input: request({ actions: [{ ...approve, port: '' }] }),
      path: 'actions.0.port',
      issue: { code: 'port_empty' },
    },
    {
      name: 'a resume action without a port',
      input: request({ actions: [{ name: 'approve', label: 'Approve', effect: 'resume' }] }),
      path: 'actions.0.port',
    },
    {
      name: 'a reject action without a port',
      input: request({ actions: [approve, { name: 'reject', label: 'Reject', effect: 'reject' }] }),
      path: 'actions.1.port',
    },
    {
      name: 'a resume port of null',
      input: request({ actions: [{ ...approve, port: null }] }),
      path: 'actions.0.port',
    },
    {
      name: 'a rerun-source action with a port',
      input: request({ actions: [approve, { ...askAgain, port: 'again' }] }),
      path: 'actions.1.port',
      issue: { code: 'port_not_allowed' },
    },
    {
      name: "a resume port of 'errorRoute'",
      input: request({ actions: [{ ...approve, port: 'errorRoute' }] }),
      path: 'actions.0.port',
      issue: { code: 'port_reserved' },
    },
    {
      name: "a reject port of 'errorRoute'",
      input: request({ actions: [approve, { ...reject, port: 'errorRoute' }] }),
      path: 'actions.1.port',
      issue: { code: 'port_reserved' },
    },
    {
      name: 'a reject port equal to a resume port',
      input: request({ actions: [approve, { ...reject, port: 'approved' }] }),
      path: 'actions.1.port',
      issue: { code: 'duplicate_port', value: 'approved' },
    },
    {
      name: 'a resume port equal to the reject port, the reject coming first',
      input: request({ actions: [reject, { ...approve, port: 'rejected' }] }),
      path: 'actions.1.port',
      issue: { code: 'duplicate_port', value: 'rejected' },
    },
    {
      name: 'a non-boolean reasonRequired',
      input: request({ actions: [approve, { ...reject, reasonRequired: 'yes' }] }),
      path: 'actions.1.reasonRequired',
    },
    {
      name: 'maxIterations below 1',
      input: request({ actions: [approve, { ...askAgain, maxIterations: 0 }] }),
      path: 'actions.1.maxIterations',
    },
    {
      name: 'a fractional maxIterations',
      input: request({ actions: [approve, { ...askAgain, maxIterations: 1.5 }] }),
      path: 'actions.1.maxIterations',
    },
    {
      name: "a form schema whose type is not 'object'",
      input: request({ schema: { ...refundForm, type: 'array' } }),
      path: 'schema.type',
    },
    { name: 'no form schema at all', input: request({ schema: undefined }), path: 'schema' },
    {
      name: 'a form schema without properties',
      input: request({ schema: { type: 'object' } }),
      path: 'schema.properties',
    },
    {
      name: 'a form property whose type is neither a name nor a list of names',
      input: request({ schema: { type: 'object', properties: { refundAmount: { type: 7 } } } }),
      path: 'schema.properties.refundAmount.type',
    },
    {
      name: 'a form property whose type list holds something other than a name',
      input: request({ schema: { type: 'object', properties: { refundAmount: { type: ['string', 7] } } } }),
      path: 'schema.properties.refundAmount.type',
    },
    {
      name: 'a non-boolean readOnly',
      input: request({ schema: { type: 'object', properties: { orderDate: { type: 'string', readOnly: 'true' } } } }),
      path: 'schema.properties.orderDate.readOnly',
    },
    {
      name: 'a non-boolean x-pii',
      input: request({ schema: { type: 'object', properties: { email: { type: 'string', 'x-pii': 'yes' } } } }),
      path: 'schema.properties.email.x-pii',
    },
    {
      name: 'a required field that is not declared',
      input: request({ schema: { ...refundForm, required: ['discount'] } }),
      path: 'schema.required.0',
      issue: { code: 'required_field_undeclared', value: 'discount' },
    },
    {
      name: 'a required field that exists only on Object.prototype',
      input: request({ schema: { ...refundForm, required: ['constructor'] } }),
      path: 'schema.required.0',
      issue: { code: 'required_field_undeclared', value: 'constructor' },
    },
    {
      name: 'a deadline without a unit',
      input: request({ deadline: { after: '3', policy: 'reject' } }),
      path: 'deadline.after',
      issue: { code: 'deadline_format' },
    },
    {
      name: 'a deadline of zero',
      input: request({ deadline: { after: '0s', policy: 'reject' } }),
      path: 'deadline.after',
      issue: { code: 'deadline_format' },
    },
    {
      name: 'a negative deadline',
      input: request({ deadline: { after: '-5m', policy: 'reject' } }),
      path: 'deadline.after',
      issue: { code: 'deadline_format' },
    },
    {
      name: 'a deadline whose template reads an unknown namespace',
      input: request({ deadline: { after: '{{foo.bar}}d', policy: 'reject' } }),
      path: 'deadline.after',
      issue: { code: 'deadline_format' },
    },
    {
      name: 'a deadline beyond the protobuf Duration range',
      input: request({ deadline: { after: '3652501d', policy: 'reject' } }),
      path: 'deadline.after',
      issue: { code: 'deadline_format' },
    },
    { name: 'a deadline without a policy', input: request({ deadline: { after: '3d' } }), path: 'deadline.policy' },
    {
      name: "a deadline policy other than 'reject'",
      input: request({ deadline: { after: '3d', policy: 'escalate' } }),
      path: 'deadline.policy',
      issue: { code: 'deadline_policy' },
    },
    { name: 'a uiSchema that is not an object', input: request({ uiSchema: 'vertical' }), path: 'uiSchema' },
    {
      name: 'a non-string proposalSourceNodeId',
      input: request({ proposalSourceNodeId: 42 }),
      path: 'proposalSourceNodeId',
    },
  ])('rejects $name', ({ input, path, issue }) => {
    const issues = issuesOf(input);
    const atPath = issues.filter((candidate) => candidate.path === path);

    expect(decisionRequestSchema.safeParse(input).success).toBe(false);
    expect(atPath.length).toBeGreaterThan(0);
    if (issue === undefined) {
      expect(atPath.every((candidate) => candidate.domain === undefined)).toBe(true);
    } else {
      expect(atPath.map((candidate) => candidate.message)).toContain(decisionIssueMessage(issue.code, issue.value));
      // The identifier, not the wording, is what a client keys on.
      expect(atPath.map((candidate) => candidate.domain)).toContainEqual(
        issue.value === undefined ? { issue: issue.code } : { issue: issue.code, value: issue.value },
      );
    }
  });

  it('reports every later action that reuses a port, each at its own index', () => {
    const issues = issuesOf(
      request({ actions: [approve, { ...hold, port: 'approved' }, { ...reject, port: 'approved' }] }),
    );

    expect(issues.map((issue) => [issue.path, issue.domain])).toEqual([
      ['actions.1.port', { issue: 'duplicate_port', value: 'approved' }],
      ['actions.2.port', { issue: 'duplicate_port', value: 'approved' }],
    ]);
  });

  it('does not count a stray rerun-source port as a shared one', () => {
    const issues = issuesOf(request({ actions: [approve, { ...askAgain, port: 'approved' }] }));

    expect(issues.map((issue) => [issue.path, issue.domain])).toEqual([
      ['actions.1.port', { issue: 'port_not_allowed' }],
    ]);
  });

  // The request-level rule reads `port` without a type guard: zod skips it once any action failed structurally.
  it('reports only the structural failure when a port is missing beside two that share one', () => {
    const issues = issuesOf(
      request({ actions: [approve, { ...reject, port: undefined }, { ...hold, port: 'approved' }] }),
    );

    expect(issues.map((issue) => [issue.path, issue.domain])).toEqual([['actions.1.port', undefined]]);
  });

  // Two absent ports would compare equal, so the request-level rule must not run on them.
  it('reports each missing port on its own, without a duplicate-port issue riding along', () => {
    const issues = issuesOf(
      request({
        actions: [
          { name: 'approve', label: 'Approve', effect: 'resume' },
          { name: 'reject', label: 'Reject', effect: 'reject' },
        ],
      }),
    );

    expect(issues.map((issue) => issue.path)).toEqual(['actions.0.port', 'actions.1.port']);
    expect(issues.map((issue) => issue.domain)).toEqual([undefined, undefined]);
  });

  it('reports a reserved port once per action and never as shared', () => {
    const issues = issuesOf(
      request({ actions: [{ ...approve, port: 'errorRoute' }, { ...hold, port: 'errorRoute' }, reject] }),
    );

    expect(issues.map((issue) => issue.domain?.issue)).toEqual(['port_reserved', 'port_reserved']);
  });

  it('reports three blank ports as three empty-port issues, without a duplicate-port issue riding along', () => {
    const issues = issuesOf(
      request({
        actions: [
          { ...approve, port: ' ' },
          { ...hold, port: ' ' },
          { ...reject, port: ' ' },
        ],
      }),
    );

    expect(issues.map((issue) => issue.path)).toEqual(['actions.0.port', 'actions.1.port', 'actions.2.port']);
    expect(issues.map((issue) => issue.domain)).toEqual([
      { issue: 'port_empty' },
      { issue: 'port_empty' },
      { issue: 'port_empty' },
    ]);
  });

  it('reports a stray rerun-source port beside a structural failure of the same action', () => {
    const issues = issuesOf(
      request({ actions: [approve, { label: 'Ask again', effect: 'rerun-source', port: 'again' }] }),
    );

    expect(issues.map((issue) => issue.path).sort()).toEqual(['actions.1.name', 'actions.1.port']);
    expect(issues.map((issue) => issue.domain)).toContainEqual({ issue: 'port_not_allowed' });
  });

  it('keeps the request-level rules running after a stray rerun-source port', () => {
    const issues = issuesOf(request({ actions: [approve, { ...askAgain, name: 'approve', port: 'again' }] }));

    expect(issues.map((issue) => issue.domain)).toEqual(
      expect.arrayContaining([{ issue: 'port_not_allowed' }, { issue: 'duplicate_action_name', value: 'approve' }]),
    );
  });

  // The effect check aborts the action the way the union's own failure did; a second issue
  // about a missing resume action for an action that never parsed would only mislead.
  it('reports an unknown effect once, without a missing-resume issue riding along', () => {
    const issues = issuesOf(request({ actions: [{ name: 'a', label: 'A', effect: 'zzz' }] }));

    expect(issues.map((issue) => issue.path)).toEqual(['actions.0.effect']);
    expect(issues[0]?.domain).toEqual({ issue: 'unknown_effect', value: declarableEffects });
  });

  it('parses into a value assignable to DecisionRequest', () => {
    expectTypeOf<z.infer<typeof decisionRequestSchema>>().toMatchTypeOf<DecisionRequest>();
  });
});

// Every level of a request is a loose object, and a loose object copies an unknown key by
// assignment, which for this one swaps the parsed output's prototype. The schema guards
// itself rather than relying on the snapshot it is usually nested in.
describe('decisionRequestSchema: own __proto__ keys, parsed on its own', () => {
  const action = '{"name":"approve","label":"Approve","effect":"resume","port":"approved"}';
  const form = '{"type":"object","properties":{}}';

  it.each([
    {
      where: 'at the request level',
      json: `{"version":1,"actions":[${action}],"schema":${form},"__proto__":{"deadline":{"after":"nonsense"}}}`,
      path: '__proto__',
    },
    {
      where: 'inside an action',
      json: `{"version":1,"actions":[{"name":"a","label":"A","effect":"resume","__proto__":{"port":"stolen"}}],"schema":${form}}`,
      path: 'actions.0.__proto__',
    },
    {
      where: 'inside the form schema',
      json: `{"version":1,"actions":[${action}],"schema":{"type":"object","properties":{},"__proto__":{"required":["x"]}}}`,
      path: 'schema.__proto__',
    },
    {
      where: 'inside a form property',
      json: `{"version":1,"actions":[${action}],"schema":{"type":"object","properties":{"amount":{"type":"number","__proto__":{"readOnly":true}}}}}`,
      path: 'schema.properties.amount.__proto__',
    },
  ])('refuses one $where', ({ json, path }) => {
    expect(issuesOf(JSON.parse(json))).toEqual([{ path, message: "the key '__proto__' is not allowed" }]);
  });
});
