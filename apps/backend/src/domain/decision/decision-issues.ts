import { fill } from '../fill-message';

// Every message the decision-request validation can produce. `{value}` is the one
// interpolation slot. Structural failures (wrong type, missing key) keep zod's wording.
export const DECISION_ISSUE_MESSAGES = {
  actions_empty: 'at least one action is required',
  name_empty: 'name must not be blank',
  label_empty: 'label must not be blank',
  unknown_effect: 'effect must be one of {value}',
  duplicate_action_name: "action name '{value}' is used more than once",
  duplicate_effect: "only one action may have effect '{value}'",
  resume_required: "an action with effect 'resume' is required",
  port_empty: 'port must not be blank',
  port_reserved: "port must not be the reserved 'errorRoute'",
  port_not_allowed: 'a rerun-source action does not route and takes no port',
  duplicate_port: "port '{value}' is used by more than one action",
  required_field_undeclared: "required field '{value}' is not declared in properties",
  deadline_format:
    "must be a duration such as '30s' or '3d' (number plus ms, s, m, h or d), above zero and at most '3652500d', or one template reference followed by its unit, such as '{{trigger.settings.waitDays}}d'",
  deadline_policy: "policy must be 'reject' or 'route'",
  deadline_port_required: "a 'route' deadline needs the port it routes to on expiry",
  deadline_port_not_allowed: "a 'reject' deadline routes through the reject action and takes no port",
  deadline_reject_action_missing: "a 'reject' deadline needs an action with effect 'reject'",
  deadline_port_equals_action_port: "deadline port '{value}' must differ from every action's port",
  source_node_without_decision_request: 'this node carries no decision request',
  source_not_a_predecessor: "proposalSourceNodeId '{value}' is not a direct predecessor of this node",
  source_missing:
    'nothing leads into this node, so it has nothing to judge; connect the step whose output it judges, or, when a Delay is the only step in front, connect that step into the Delay',
  source_ambiguous:
    'several steps lead into this node, or into the Delay in front of it; name the step it judges in proposalSourceNodeId, with a line from that step straight into this node, or keep one connection into the Delay',
  source_has_decision_request: "proposal source '{value}' carries its own decision request and cannot be re-run",
  delay_with_decision_request: 'a Delay waits for its period and takes no decision request',
  error_policy_continue:
    "errorPolicy 'continue' would send a failure of this node down every port; use 'fail' or 'errorRoute'",
} as const;

export type DecisionIssueCode = keyof typeof DECISION_ISSUE_MESSAGES;

// Every way a submitted decision can be refused against the node's decision request.
export const SUBMITTED_DECISION_ERRORS = {
  unknown_action: "the decision request offers no action named '{value}'",
  reason_required: "action '{value}' requires a reason",
  comment_required: "action '{value}' requires a comment",
  edits_not_allowed: "action '{value}' does not take edits",
  unknown_field: "field '{value}' is not in the decision schema",
  field_not_editable: "field '{value}' is read-only",
  required_field_missing: "required field '{value}' must not be emptied",
  field_shape_changed: "field '{value}' must keep its shape: an object stays an object and a list stays a list",
} as const;

export type SubmittedDecisionErrorCode = keyof typeof SUBMITTED_DECISION_ERRORS;

export function decisionIssueMessage(code: DecisionIssueCode, value?: string): string {
  return fill(DECISION_ISSUE_MESSAGES[code], value);
}

export function submittedDecisionErrorMessage(code: SubmittedDecisionErrorCode, value?: string): string {
  return fill(SUBMITTED_DECISION_ERRORS[code], value);
}

// Rides on the zod issue as `params` and is read back by the HTTP serializer, so a client
// branches and translates on the identifier and never on the wording of `message`.
export type DecisionIssueParams = { issue: DecisionIssueCode; value?: string };

function decisionIssueParams(code: DecisionIssueCode, value: string | undefined): DecisionIssueParams {
  return value === undefined ? { issue: code } : { issue: code, value };
}

export function decisionIssue(code: DecisionIssueCode, path: PropertyKey[], value?: string) {
  return {
    code: 'custom' as const,
    message: decisionIssueMessage(code, value),
    path,
    params: decisionIssueParams(code, value),
  };
}

// The same issue, shaped as the options a `.refine` takes.
export function decisionRefinement(code: DecisionIssueCode, value?: string) {
  return { error: decisionIssueMessage(code, value), params: decisionIssueParams(code, value) };
}

export function decisionIssueOf(issue: unknown): DecisionIssueParams | undefined {
  const params = typeof issue === 'object' && issue !== null ? (issue as { params?: unknown }).params : undefined;
  if (typeof params !== 'object' || params === null) return undefined;
  const { issue: code, value } = params as { issue?: unknown; value?: unknown };
  if (typeof code !== 'string' || !Object.hasOwn(DECISION_ISSUE_MESSAGES, code)) return undefined;
  return decisionIssueParams(code as DecisionIssueCode, typeof value === 'string' ? value : undefined);
}
