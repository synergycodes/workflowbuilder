# @workflow-builder/execution-worker

> **Note:** setup is in [root README "Path C. Run the full stack demo"](../../README.md#path-c-run-the-full-stack-demo). This file documents the worker's internals.

Background process that executes workflow graphs submitted by the backend. A Temporal Worker built on `@workflowbuilder/temporal`; the domain logic in `execution-core` has no Temporal dependency.

## Role

```
backend  ──▶  Temporal (queue)  ──▶  execution-worker  ──┬──▶  execute node (AI agent, decision, …)
                                                          ├──▶  emit execution events → Postgres
                                                          └──▶  update execution status → Postgres
```

The worker polls a task queue, runs activities, and persists side-effects. All workflow logic lives in [@workflow-builder/execution-core](../../packages/execution-core/README.md); the worker is the adapter that wires that logic to Temporal primitives.

## Running alone

For debugging only. `pnpm dev:ai-studio` from the root starts the worker alongside backend and frontend.

```bash
pnpm dev:worker          # alias for pnpm --filter execution-worker dev
```

Requires Postgres + Temporal running. Start them with `pnpm infra:up`.

## Environment

See `.env.example`. Everything the bundled dev stack needs has a working default; the `AI_*` trio is optional:

| Var                  | Purpose                               | Default                                              |
| -------------------- | ------------------------------------- | ---------------------------------------------------- |
| `DATABASE_URL`       | Execution events + status             | `postgresql://wb:wb@127.0.0.1:5432/workflow_builder` |
| `TEMPORAL_ADDRESS`   | Temporal server address               | `127.0.0.1:7233`                                     |
| `TEMPORAL_NAMESPACE` | Namespace. Must match the backend's   | `default`                                            |
| `AI_API_KEY`         | LLM for AI Agent nodes (optional)     | — (AI Agent nodes fail)                              |
| `AI_BASE_URL`        | Any OpenAI-compatible endpoint        | — (AI Agent nodes fail)                              |
| `AI_MODEL`           | Model id, as the endpoint spells it   | — (AI Agent nodes fail)                              |
| `TAVILY_API_KEY`     | AI Agent's web-search tool (optional) | — (tool disabled)                                    |

The three `AI_*` variables are optional by design, but all-or-nothing — the contract is described
once in [`@workflow-builder/ai-config`](../../packages/ai-config/README.md), which both apps read
through. The worker boots without them and runs every non-AI node, and an AI Agent node that is
reached fails with the `ai_not_configured` code rather than taking the whole worker down.
`AI_API_KEY` was previously called `OPENROUTER_API_KEY`; the old name is no longer read.

Point `AI_BASE_URL` at any OpenAI-compatible server — a gateway, or a model hosted inside your
own network — and model requests stay inside it. That covers the model only: the optional
web-search tool calls Tavily's API whenever `TAVILY_API_KEY` is set, a node enables web search and
the model invokes the tool, so leave the key unset if nothing may call out; Temporal and the
database go wherever `TEMPORAL_ADDRESS` and `DATABASE_URL` point. There is no built-in endpoint or model:
`.env.example` pre-fills the OpenRouter values the worker used before they became configurable.

The connection to Temporal is env-driven too: `TEMPORAL_TLS`, `TEMPORAL_API_KEY` and the
`TEMPORAL_TLS_CA_PATH` / `TEMPORAL_TLS_CERT_PATH` / `TEMPORAL_TLS_KEY_PATH` trio cover a hardened
cluster or Temporal Cloud. Both apps read them through
[`@workflow-builder/temporal-connection`](../../packages/temporal-connection/README.md), so the rules
cannot drift, but each environment must still agree on the namespace — the full table is in
[`apps/backend/README.md`](../backend/README.md#connecting-to-a-secured-temporal-cluster).

## Structure

```
src/
├── database.ts            # Raw SQL for exec events + status updates (no Drizzle — avoids backend schema coupling)
├── env.ts                 # Env reading with the defaults documented above (TEMPORAL_* come from @workflow-builder/temporal-connection)
└── engines/
    └── temporal/
        ├── worker.ts                      # Worker bootstrap: executors + store, handed to WorkflowBuilderPlugin
        └── workflows.ts                   # One-line re-export of runWorkflow for Temporal's bundler
```

The workflow itself, the activity contract and the event emitter live in
[`@workflowbuilder/temporal`](../../packages/temporal/README.md). This app only supplies what is its
own: one executor per node type and the database as the store port.

## Temporal specifics

- **Task queue:** `workflow-execution`, read from `plugin.taskQueue` so the backend and the worker cannot drift apart. Both default to the same constant in the package.
- **Namespace:** `TEMPORAL_NAMESPACE`, default `default`. Unlike the task queue this is _not_ shared through the plugin: both apps read it through `@workflow-builder/temporal-connection`, but each environment has to set the same value — a mismatch is silent, the worker simply never sees the backend's submissions.
- **Workflow ID:** `execution-<executionId>` — deterministic, lets the backend cancel by execution ID. Also owned by the package.
- **Activity timeouts:** DB activities get 30s / 5 retries; node activities (may call LLMs) get 10m / 2 retries. Exported as `DEFAULT_DATABASE_ACTIVITY_PROFILE` and `DEFAULT_NODE_ACTIVITY_PROFILE`.
- **Retries per failure:** an executor throwing `PermanentNodeExecutionError` stops on its first attempt; `TransientNodeExecutionError` retries within the profile's limit. An unclassified throw keeps the profile's uniform retry. Every failure the reference executors make a judgment on is in the table below.
- **Tool loop inside one Activity:** the AI agent's web-search loop (up to 4 steps) runs entirely inside the node's `executeNode` Activity, so a retry repeats every model call and search made so far. Acceptable while the only tool is read-only; the reasoning, the cost caps and the point at which a tool must get its own Activity are in [`ai-agent-tool-loop-activity.decision-log.md`](src/activities/ai-agent-tool-loop-activity.decision-log.md).
- **Sandbox constraint:** `workflows.ts` is bundled into V8 with no Web APIs. It may only re-export from `@workflowbuilder/temporal/workflow`, never from the package root.
- **Editing the package:** the worker imports its built `dist`, so run `pnpm build:temporal` after changing `packages/temporal/src`.
- **Deploys that widen the resolution envelope:** the update validator lives in the worker's workflow bundle and refuses an unknown resolution key. A backend that starts sending a new key before the workers accept it gets `verdict_malformed`, which the decision endpoint answers with 500. For independently deployed services the order is migrations, then workers, then the backend. The reference compose cannot express it: the backend is the migrator and the worker waits for it, so `docker compose up` recreates the backend first and leaves a window of seconds in which a reject answers 500 (see [`deploy/ai-studio/README.md`](../../deploy/ai-studio/README.md)). The `outcome` key shipped this way.
- **Deploys that change the emitted event set:** drain in-flight runs first. Replaying an old run's history against a new emit sequence diverges — see [`replay-audit.md`](../../packages/execution-core/replay-audit.md) rule 9. A change gated behind `patched()`, such as the 0.5.0 event scheduler, needs no drain, but rolls forward only: a run started on the new worker stalls on an older one. See [Versioning and replay](../../packages/temporal/README.md#versioning-and-replay).

### Failure classification

Each judgment is made at the throw site that owns the error. The runner and the adapter never infer a class from a status code, so a consumer's own executors are unaffected by this table.

| Failure                                                                                           | Class     | Code                                        |
| ------------------------------------------------------------------------------------------------- | --------- | ------------------------------------------- |
| AI Agent: provider answered 401 or 403                                                            | permanent | `provider_auth_rejected`                    |
| AI Agent: provider answered any other 4xx except 408 and 429                                      | permanent | `provider_rejected_request`                 |
| AI Agent: provider answered 429                                                                   | transient | `provider_rate_limited`                     |
| AI Agent: provider answered 5xx                                                                   | transient | `provider_unavailable`                      |
| AI Agent: provider answered 408, or the connection failed                                         | transient | `provider_unreachable`                      |
| AI Agent: structured answer ended on anything but `stop`                                          | transient | `structured_output_incomplete`              |
| AI Agent: `outputSchema` is not a JSON Schema of type `object`                                    | permanent | `output_schema_invalid`                     |
| AI Agent: `AI_*` variables missing                                                                | permanent | `ai_not_configured`                         |
| AI Agent, Decision, Delay, a decision step's deadline: template reference malformed or unresolved | permanent | `template_malformed`, `template_unresolved` |
| Decision: no branch matched                                                                       | permanent | `no_branch_matched`                         |
| Human decision or Review: node carries no decision request                                        | permanent | `decision_request_missing`                  |
| Human decision or Review: the deadline cannot be applied                                          | permanent | `deadline_invalid`                          |
| Delay: the period cannot be applied                                                               | permanent | `deadline_invalid`                          |

The provider's own error is attached as `cause`, and `node_failed` reports the deepest non-empty cause's text, so the provider's message reaches the UI as it did before classification. A refused connection is the exception: the SDK reports it as `Cannot connect to API:` with nothing after the colon, because the reason sits in an `AggregateError` it wraps — one entry per address tried. Only messages survive the activity boundary, so the classifier attaches the first entry (`connect ECONNREFUSED ::1:11434`) as the cause instead of the SDK error. The classifier's own message, which names the HTTP status, is one level up and visible only in Temporal's failure record. 409 is permanent on purpose, unlike the AI SDK's own retry default: no chat provider is known to answer 409 for a condition a retry would clear. Two kinds of SDK error stay unclassified and keep the profile's uniform retry: a response the SDK could not parse (a 2xx with a non-JSON body, typically a proxy answering with HTML) and errors raised without any provider response (a malformed tool call from the model, no output generated), which describe model behaviour a retry can change. Marking a failure transient does not buy extra attempts — the node profile still caps them.

## A deadline on a decision step

`ai-studio/human-decision` and `ai-studio/review` share one executor, `src/executors/human-decision.ts`, and it does nothing but park: it returns `{ waiting: true }`, and the decision arrives through the backend's decision route. When the node's `decisionRequest` carries a `deadline`, the executor also returns `deadline: { afterMs, onExpiry }`, which `@workflowbuilder/temporal` turns into a timer named with the node's label:

- `afterMs` is the deadline's `after`, resolved through `resolveTemplate` when the node starts to wait and parsed with `parseDuration` from `@workflow-builder/execution-core`. A literal such as `5d` is read as it stands; `{{trigger.settings.waitDays}}d` takes the run's value, so the period is known only at this point. `0s` expires the node as soon as it waits.
- With `policy: 'route'`, `onExpiry` completes the node with `{ expired: true, resolvedBy: 'timer' }` on the deadline's `port`.
- With `policy: 'reject'`, it completes the node as the reject action would, with `resolvedBy: 'timer'`, on the reject action's port, and declares the run's outcome `rejected` by `timer`.

The backend refuses a deadline its rules do not allow before a run starts, so the executor's own checks guard a graph that reached the worker another way. A period that resolves to no duration (a sign, an exponent, more than 3652500 days, or a template whose value is empty), a `route` deadline without a port, a `reject` deadline without a reject action and an unknown policy fail the node permanently with `deadline_invalid`; a template whose value the run lacks fails with `template_unresolved`, as in any other field. Tests: `src/executors/human-decision.test.ts`, "a deadline on a %s node".

## A Delay step

`ai-studio/delay` runs `src/executors/delay.ts`. It parks with `node.delay.after`, the period the backend lifts out of `data.properties.delay`, as its deadline, resolved and parsed as a decision step's `after` above, and returns `{ waiting: true, yieldsToFailure: true, deadline: { afterMs, onExpiry } }`. It carries no decision request, and when the period passes it completes with `{ resolvedBy: 'timer' }` on no port, so every line out of it goes on. It reads only the node's id and `delay`, so another product registers it under its own type name. Nobody acts on it, so a fatal failure elsewhere in the run drops its wait at once instead of keeping the run open for its period; a decision sent to it is refused by the backend, and its due time moves through the backend's due-time route.

Publish and execute refuse an empty or malformed period, a fixed `0d` among them. A node without `delay` is no Delay to the backend, so it passes publish and fails at the step with `deadline_invalid`. A period from the run's data that resolves to no duration fails the step permanently with `deadline_invalid` when the run reaches it, and the message quotes the template, never the value, which the run log would show unredacted; a reference the run lacks fails with `template_unresolved`; a zero from the data waits and resolves at once. Tests: `src/executors/delay.test.ts`. The reasons are in [`delay.decision-log.md`](src/executors/delay.decision-log.md).

## Template references

The AI Agent's `systemPrompt`, both sides of a Decision condition (`x`, `y`), a decision step's deadline `after` and a Delay's `after` pass through `resolveTemplate` from `@workflow-builder/execution-core` before the node runs. A reference is accepted only in the form the variable picker stores it: `{{namespace.path}}` with no whitespace inside the braces and no empty path segment, e.g. `{{nodes.writer-1.response}}`, `{{trigger.email?}}`, `{{variables.tone | default:'neutral'}}`. `{{ nodes.x }}`, `{{nodes.x }}` and `{{nodes.x? }}` fail the node as a permanent `template_malformed`; whitespace is tolerated only around the `|` and `:` of the `default` modifier. A hand-written prompt that padded the braces for readability has to drop the padding. `@workflowbuilder/temporal` exports the same resolver as `resolveTemplate`, so executors outside this repository follow the same grammar, and a change to it ships in a release of that package. The three forms, the strict-by-default reasoning and the full grammar are in the [execution-core README](../../packages/execution-core/README.md#template-references); the user-facing rule is in the [variable picker guide](../docs/src/content/docs/guides/use-variable-picker.mdx).

## AI Agent structured output

An AI Agent node may carry `outputSchema`, a JSON Schema object. The executor then asks the model for an answer matching it and the node's output is the parsed answer, with no `response` key beside it. Without the key the node keeps returning `{ response: text }`. Web search runs in either mode; its loop allows four steps and sends `tool_choice: 'none'` on the last, so the model answers instead of searching again. A value without `type: 'object'` at its root fails the node as a permanent `output_schema_invalid` before any model call. A top-level `response` or `input` string is best avoided: an AI Agent downstream reads that one field as the whole output and drops the rest.

The model is created with `supportsStructuredOutputs: true`. Without that flag the OpenAI-compatible provider drops the schema, sends plain JSON mode and only warns, so the keys would come from the model's guess. The provider sends `strict: true` by default. OpenAI's strict mode requires the schema to list every property in `required` and set `additionalProperties: false`; an endpoint that refuses the schema answers 4xx, which [Failure classification](#failure-classification) makes permanent. The endpoint has to support the `json_schema` response format at all. OpenRouter's documentation says it honours it only on models that advertise structured outputs, so check the model before a demo.

The worker forwards the schema untouched and does not validate the answer against it: for a plain JSON Schema the SDK only parses the answer as JSON, so an endpoint that ignores the schema hands the node whatever JSON came back. The model still does not see the schema as authored. The backend stores the snapshot as `jsonb`, which does not keep object key order (Postgres puts shorter keys first), and in strict mode OpenAI generates fields in schema order: the Refund Review preset reaches the model as `orderDate`, `replyDraft`, `refundAmount`, `internalReasoning`, so no field can be pinned first. An answer the SDK cannot parse as JSON fails with `NoObjectGeneratedError`, which is not a provider error, so it stays unclassified. An answer that ends on anything but a `stop` finish, whether truncated (`length`), filtered (`content-filter`), or still calling a tool on the loop's last step (`tool-calls`, from an endpoint that ignores `tool_choice: 'none'`), fails the node as a transient `structured_output_incomplete`, whose message names the finish reason the SDK's own `No output generated.` leaves out.

## Where the engine is wired

Temporal is the engine Workflow Builder ships and tests. The seams, should a deployment need a different one: `WorkflowEnginePort`, implemented by `TemporalWorkflowEngine` and constructed in `apps/backend/src/engine/index.ts`, and `runGraph` from `@workflow-builder/execution-core/workflow`, which knows nothing about Temporal.
