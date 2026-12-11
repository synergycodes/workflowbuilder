/**
 * Effects a decision request may declare on its actions. `resume-with-edits` is deliberately absent:
 * it is never declared; the backend derives it when a `resume` call carries edits.
 */
export const DECLARABLE_DECISION_EFFECTS = ['resume', 'reject', 'rerun-source'] as const;

/** One of {@link DECLARABLE_DECISION_EFFECTS}. */
export type DeclarableDecisionEffect = (typeof DECLARABLE_DECISION_EFFECTS)[number];

/** Every effect a decision can take, including the derived `resume-with-edits`. */
export type DecisionEffect = DeclarableDecisionEffect | 'resume-with-edits';

type DecisionActionBase = {
  /**
   * What a submitted decision names. Unique within the request. Any string: the client's
   * vocabulary, not an engine keyword.
   */
  name: string;
  /** Text shown to the decider. */
  label: string;
};

/** Accepts the proposal, edited or not: the run continues on `port`. One or more per request, each on its own port. */
export type ResumeDecisionAction = DecisionActionBase & {
  effect: 'resume';
  /** Required: the id of the output handle the run continues on. Never `errorRoute`. */
  port: string;
  /** Whether the decider must give a reason. Defaults to `false`. */
  reasonRequired: boolean;
};

/** Rejects the proposal: the run continues on `port`. At most one per request, and the only action that records an outcome. */
export type RejectDecisionAction = DecisionActionBase & {
  effect: 'reject';
  /** Required: the id of the output handle the run continues on. No other routed action may share it. */
  port: string;
  /** Whether the decider must give a reason. Defaults to `false`. */
  reasonRequired: boolean;
};

/**
 * Re-runs the proposal source with the decider's comment. At most one per request. Takes no
 * `port`: it does not route.
 */
export type RerunSourceDecisionAction = DecisionActionBase & {
  effect: 'rerun-source';
  /** Upper bound on re-runs of the proposal source. Integer of at least 1. Defaults to `3`. */
  maxIterations: number;
};

/**
 * One action the decider can take, discriminated on `effect`. `reasonRequired` and
 * `maxIterations` may be omitted in authored JSON; the backend parser materialises their
 * defaults, so a parsed request always carries them. The port of a `resume` or `reject` action is
 * always authored, never defaulted.
 */
export type DecisionAction = ResumeDecisionAction | RejectDecisionAction | RerunSourceDecisionAction;

/** Time limit on a node waiting for the decision. */
export type DecisionDeadline = {
  /**
   * Counted from the moment the node parks. A duration, a number followed by `ms`, `s`, `m`, `h`
   * or `d` such as `'30s'` or `'3d'`, or a template resolved when the node parks.
   */
  after: string;
  /** What happens when `after` elapses. Typed open for future policies; `'reject'` and `'route'` are accepted. */
  policy: string;
  /** The port the run continues on. Required with `route`, refused with `reject`. */
  port?: string;
};

/**
 * A decision the request accepted: what is recorded on the node's completion and audited.
 * `action` is the name of the chosen action; where it routes stays on the request, so the
 * port is never written twice. `effect` is `resume-with-edits` when a resume carried edits.
 * `resolvedBy` names who settled it, `human` when the decision endpoint did.
 */
export type Decision = {
  action: string;
  effect: DecisionEffect;
  /**
   * A patch of the proposal, carried unapplied: an object merges field by field, a list element by
   * element (unlike JSON Merge Patch), and `null` empties a field.
   */
  edits: Record<string, unknown>;
  reason?: string;
  comment?: string;
  resolvedBy: string;
};

/** A waiting node's output when a `route` deadline resolved it: no action was chosen. */
export type DeadlineExpiry = {
  expired: true;
  resolvedBy: 'timer';
};

/**
 * What a node asks a human to decide before the run continues. Authored under
 * `data.properties.decisionRequest` in the editor snapshot and lifted to `BaseNode.decisionRequest`.
 * Any node type may carry one. Unknown keys at every level are preserved.
 */
export type DecisionRequest = {
  /** Shape version of the request. A future shape change bumps it. */
  version: 1;
  /**
   * Actions offered to the decider: one or more `resume`, at most one `reject`, at most one
   * `rerun-source`. Every routed action has its own port. Their order is kept as authored.
   */
  actions: DecisionAction[];
  /**
   * JSON Schema of the decision form. `readOnly: true` marks a field the decider cannot
   * edit; `x-pii: true` marks personal data. Opaque to the engine.
   */
  schema: Record<string, unknown>;
  /** JsonForms UI schema for the decision form. Passed through; never read by the backend. */
  uiSchema?: Record<string, unknown>;
  /**
   * The proposal source: the node whose output the decider judges. When set it must be a
   * direct predecessor of the deciding node; when absent it is the node's single direct
   * predecessor. Publishing refuses a request whose source does not resolve, so a published
   * decision always names one node to judge.
   */
  proposalSourceNodeId?: string;
  /**
   * Absent means the node waits forever. Otherwise the engine arms a timer, and when it fires
   * first the node resolves by `policy`.
   */
  deadline?: DecisionDeadline;
};
