# AI Studio — Execution Backend

> ⚠️ **Reference implementation, local development only.**
> No real authentication. The bundled `AllowAllAuthPort` permits every caller and every action (see `src/auth/`), and the constructor refuses to start without the explicit `WB_AUTH_PORT=allow-all` opt-in so a forgotten env var fails loudly. No tenant isolation. The HTTP server and the docker-compose services bind to `127.0.0.1` by default. Do not expose to the internet or shared networks without first plugging in a real `AuthPort`, see [`auth-port.decision-log.md`](./auth-port.decision-log.md) for the seam, default, and a JWT adapter sketch.
>
> Seams for consumers to plug in: [`AuthPort`](./auth-port.decision-log.md) for authn/authz, [`TenantContextPort`](./tenant-context-port.decision-log.md) for multi-tenant identity propagation (wiring guide: [`multi-tenancy.md`](./multi-tenancy.md)).

> **Note:** setup is in [root README "Path C. Run the full stack demo"](../../README.md#path-c-run-the-full-stack-demo). This file documents the backend's internals, not how to start it.

Backend execution layer for Workflow Builder AI Studio plugin. Runs AI workflows defined on the canvas via Temporal and an OpenAI-compatible LLM endpoint (`AI_BASE_URL`).

## Architecture

Hexagonal - the backend reaches the engine through **ports**. Temporal, via `TemporalWorkflowEngine`, is the engine shipped and tested.

```
Frontend (React)
     │                                                  ┌── execute node (AI agent, decision, …)
     ▼                                                  │
 Backend (Hono) ──▶ WorkflowEnginePort ──▶ Temporal ──▶ Worker ──┼── emit event → Postgres
     ▲                 │                                  │      │
     │                 └─ impl: TemporalWorkflowEngine    │      └── update status → Postgres
     └── SSE stream (Postgres LISTEN/NOTIFY) ◀────────────┘
```

- **Backend** (`apps/backend`) — Hono HTTP server, workflow CRUD, SSE streaming via Postgres LISTEN/NOTIFY. Submits executions through `WorkflowEnginePort`.
- **Engine adapter** (`apps/backend/src/engine/index.ts`) - wires `TemporalWorkflowEngine` from [`@workflowbuilder/temporal/client`](../../packages/temporal/README.md), which implements `WorkflowEnginePort` against Temporal. This file is the one place that names the engine.
- **Worker** (`apps/execution-worker`) — Temporal worker. Activities delegate node execution to `execution-core`. See the [worker README](../execution-worker/README.md).
- **Domain** (`packages/execution-core`) — pure graph runner + ports + node executors. No Temporal, no HTTP. See the [execution-core README](../../packages/execution-core/README.md).
- **Frontend** (`apps/ai-studio`) — full AI workflow product. Composes `@workflowbuilder/sdk` directly via JSX, with a slim plugin only for per-node run status and edge run states (an `OptionalEdgePath` wrapper). Owns Play/Stop controls, log panel and node detail.

## Decision request on a node

A node asks a human for a decision by carrying `data.properties.decisionRequest`: the actions offered, the JSON Schema of the form, the node whose output is judged, and an optional deadline. Any node but a Delay may carry one: the backend and the decision endpoint find the request by this field, never by `type`. The mapper lifts it to `BaseNode.decisionRequest`, out of `config`.

The runner does not read the field, deliberately: it learns no product's vocabulary, so a run stops where a node's executor returns a waiting result. A request on a node that never parks therefore validates, reaches the worker and asks nobody anything. The nodes whose executor does nothing but park are `ai-studio/human-decision` and `ai-studio/review`, which share `apps/execution-worker/src/executors/human-decision.ts` and its `{ waiting: true }`, with the period and the expiry when the request carries a deadline; `apps/ai-studio/src/components/human-decision/node-template/` renders one output handle per action that carries a port.

The request is validated on `POST /:id/publish` and `POST /:id/execute`, never on `PATCH /:id/draft`: a draft is legitimately mid-edit. A broken request answers with the existing `invalid_snapshot` 400, whose `details[].path` points at the node index and field, for example `nodes.1.data.properties.decisionRequest.actions.1.effect`. A `resume` or `reject` action always names its `port`: a port is the id of an output handle on the canvas, and the backend supplies no default for it. A `rerun-source` action takes no port, because it does not route. A request offers one or more `resume` actions, each its own branch, at most one `reject` and at most one `rerun-source`. Every routed action has its own port: a port two actions share is refused as `duplicate_port` on the later one. A node that carries a request may not set `errorPolicy: 'continue'`, since a failure would then light every port at once; `fail` and `errorRoute` are accepted. A `deadline` closes the wait when its period passes with no decision: `{ after, policy, port? }`. `after` is a period above zero, such as `30s`, `90m` or `3d`, or one template reference followed by its unit, such as `{{trigger.settings.waitDays}}d`, which the executor resolves when the node starts to wait; anything else is `deadline_format`. `policy: 'reject'` ends the wait through the reject action, so the request needs one (`deadline_reject_action_missing`) and the deadline takes no port (`deadline_port_not_allowed`). `policy: 'route'` resumes the run down the deadline's own `port`, which is required (`deadline_port_required`) and must differ from every action's port (`deadline_port_equals_action_port`). Any other policy is `deadline_policy`. These rules between the deadline and the actions apply on publish and execute only: a stored run is read back with the shape alone, so one published before they existed stays decidable. Structural issues come first; the graph rules (proposal source, predecessors) run once the structure parses, so a second round of issues can follow a fix. Every domain message the validation can produce is listed in `src/domain/decision/decision-issues.ts`. Each such detail also carries `domainCode`, its key in that dictionary, and `params` with the value the message interpolates, so a client branches and translates on the identifier and never on the wording; `code` stays zod's own.

One key is refused outright, wherever it sits. An own `__proto__` anywhere in the snapshot answers `invalid_snapshot` 400 naming its path: `JSON.parse` turns it into an ordinary key, and a loose object copies unknown keys by assignment, which for that one swaps the parsed output's prototype and hands the engine a request no schema ever saw. The check does not weigh position, so it also refuses a `__proto__` buried inside an opaque node property, where zod never copies keys one by one and the key is inert. A node type that keeps a raw JSON document in `data.properties` therefore cannot carry one.

A submitted decision is checked against the request by `validateSubmittedDecision` in `src/domain/decision/` and delivered by the endpoint below. Shape, rules and the reasoning are in [`decision-request.decision-log.md`](./decision-request.decision-log.md).

### A Delay step

A Delay waits for the period in `data.properties.delay.after`, then goes on along every line out of it; its executor is described in the [worker README](../execution-worker/README.md#a-delay-step). Like a decision request, it is found by data on the node: any node that carries the reserved key `delay`, an object with a string `after`, is a Delay, whatever its type, and the mapper lifts it to `BaseNode.delay`, out of `config`. A node without the key is no Delay, whatever its type is called. Two rules apply to it:

- Publish and execute refuse a Delay whose `after` is not a period `isDeadlineAfter` accepts, an empty one and a fixed `0d` included (`deadline_format`, at `delay.after`), and a Delay that carries a `decisionRequest` (`delay_with_decision_request`). A stored run is read back with the shape alone, which checks only structure: `delay` must be an object with a string `after`, never `null`, and a malformed one is refused with zod's own issue and no `domainCode`. The period's grammar is checked on publish and execute only, as the deadline's rules between fields are.
- A decision step behind a Delay judges the step in front of the Delay: the proposal source is the one step, other than the decision step, that reaches the Delay through Delays alone, however they branch, meet or loop. The rule is read once per flow, so its cost is linear in the flow's edges. With nothing in front of them the request is refused as having no predecessor (`source_missing`), and the message says to connect the step into the first Delay. With several steps in front it is refused unless it names a step drawn straight into the decision step: `source_ambiguous` with no source or with the Delay named, whose message says to keep one step in front of the Delays or to name such a step, and `source_not_a_predecessor` for a step in front of the Delay that has no line of its own into the decision step. An explicit `proposalSourceNodeId` must still be a direct predecessor.

A waiting Delay carries no request, so a decision sent to it answers `409 node_not_waiting`, and its due time moves through the due-time route below like a deadline's. The reasons are in [`delay.decision-log.md`](../execution-worker/src/executors/delay.decision-log.md) and in [`decision-request.decision-log.md`](./decision-request.decision-log.md), decision 36.

### Deciding: `POST /api/executions/:id/decision`

Body: `{ nodeId, attempt, action, edits?, reason?, comment? }`. `action` is the `name` of one of the node's actions. `attempt` is how many times the node has parked in this run (its `node_waiting` count; today always 1). `edits` are a patch of the proposal for whoever reads the decision to apply; the node's output carries them unapplied. Nothing applies them yet, so a step after the decision that reads the source's output sees the proposal without the corrections (follow-up: decision-settled-values). An object merges field by field and a list element by element, so a field whose schema declares `properties` or `items` must keep that shape; only `null` also passes, where the field's `type` allows it. Checks run in this order, each answering before the next: row, authorization (`executions:decide` with the row's `{ workflowId, tenantId, status }`; a deny wins over 404), status, body, node, decision, `attempt`, effect, engine. The engine is asked once; nothing is retried. Success: `200 { executionId, nodeId, attempt, action, effect }`. Codes and messages live in `src/routes/decision-refusals.ts`.

The route stamps `resolvedBy: 'human'` on the decision; a body naming an initiator is ignored. A decision on any `resume` action continues the run on that action's port and declares no outcome. A `reason` is accepted with any action and required wherever the chosen routed action sets `reasonRequired`. A `reject` also declares the run's outcome, edge or no edge: the run closes `completed` unless another branch ends it `incomplete` or `failed`, `GET /api/executions/:id` answers `outcome: 'rejected'` and `resolvedBy: 'human'`, or `'timer'` when a `reject` deadline expired first (`null` otherwise), and `execution_completed` carries `{ outcome: { value, resolvedBy, nodeId } }`. Publish requires no edge on a reject port.

| Status | Code                        | When                                                                                                                                  |
| ------ | --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| 400    | `validation_error`          | Body shape                                                                                                                            |
| 400    | `invalid_decision`          | Submission against the request; `details[0].code` is a `SUBMITTED_DECISION_ERRORS` key                                                |
| 404    | `execution_not_found`       |                                                                                                                                       |
| 404    | `node_not_found`            | Not in the run's snapshot                                                                                                             |
| 409    | `execution_not_waiting`     | Terminal or cancelling run, or the engine no longer has it                                                                            |
| 409    | `node_not_waiting`          | No request on the node (such as a Delay), never parked, or not waiting now. Final                                                     |
| 409    | `decision_already_made`     | The first decision won, whoever sent it, or the deadline closed the wait first                                                        |
| 409    | `decision_attempt_mismatch` | The answer carries the current `attempt`                                                                                              |
| 501    | `effect_not_supported`      | `rerun-source`, until the engine can re-run a source                                                                                  |
| 503    | `decision_delivery_timeout` | No worker accepted it in time. It may still land: resend (`Retry-After`); `decision_already_made` then names the wait, not the sender |

A decision that arrives after the deadline closed the wait answers `409 decision_already_made`, as a second decision does: some resolution won this wait.

### Moving a due time: `POST /api/executions/:id/deadline-change`

A caller with `executions:decide` moves the due time of a node that waits with a deadline: later, earlier, or into the past, which expires the deadline at once and sends the run down its expiry path. A `reject` deadline refuses a time already past: expiring at once would reject the run in the timer's name and skip the reason the reject action requires. A Delay waits with a deadline and no request, so its due time moves the same way, and a due time in the past lets it go on at once. Body: `{ nodeId, attempt, dueAt }`, and no other key. `attempt` is the node's `node_waiting` count, as for a decision. `dueAt` is ISO 8601 with `Z` or an offset; a time without a zone is refused. Checks run in this order, each answering before the next: row, authorization (`executions:decide` with the row's `{ workflowId, tenantId, status }`; a deny wins over 404), status, body, node, `attempt`, engine. Success: `200 { executionId, nodeId, attempt, dueAt }`, where `dueAt` is the instant the engine stored, in UTC. The run's log gets a `node_deadline_changed` event with `{ dueAt, previousDueAt }`, plus `changedBy`, the caller's `subject` from the auth port, unless the caller is anonymous; the node keeps waiting. Codes and messages live in `src/routes/deadline-change-refusals.ts`; the reasons are in [`deadline-change.decision-log.md`](./deadline-change.decision-log.md).

| Status | Code                               | When                                                                                                                                                                         |
| ------ | ---------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 400    | `validation_error`                 | Body shape, an unknown key (one detail per key), a `dueAt` the engine cannot wait until, or a past `dueAt` on a `reject` deadline (`due_time_past_rejects`), both at `dueAt` |
| 404    | `execution_not_found`              |                                                                                                                                                                              |
| 404    | `node_not_found`                   | Not in the run's snapshot                                                                                                                                                    |
| 409    | `execution_not_waiting`            | Terminal or cancelling run, or the engine no longer has it                                                                                                                   |
| 409    | `node_not_waiting`                 | Never parked, or not waiting now                                                                                                                                             |
| 409    | `deadline_attempt_mismatch`        | The answer carries the current `attempt`                                                                                                                                     |
| 409    | `deadline_missing`                 | The node waits without a deadline                                                                                                                                            |
| 409    | `deadline_already_resolved`        | A decision or the deadline already closed the wait                                                                                                                           |
| 503    | `deadline_change_delivery_timeout` | Not confirmed in time; it may have landed. Send the same `dueAt` again (`Retry-After`): it is recorded once                                                                  |

### Trying several resume actions on the local stack

A review with two normal outcomes and a rejection: `complete` and `incomplete` are both `resume` actions, each on its own port with its own next node; `reject` has no edge, which is a deliberate end. `reasonRequired` may stand on any action with a port and defaults to `false`; here `reject` sets it. The run below never reaches an AI node. Save this as `review.json`:

```json
{
  "name": "Review with two outcomes",
  "draftJson": {
    "nodes": [
      {
        "id": "trigger-1",
        "type": "start-node",
        "position": { "x": 0, "y": 200 },
        "data": {
          "isStartNode": true,
          "type": "ai-studio/trigger",
          "icon": "Lightning",
          "segments": [],
          "properties": { "label": "Case received", "description": "", "inputPrompt": "" }
        }
      },
      {
        "id": "review-1",
        "type": "ai-studio/human-decision",
        "position": { "x": 350, "y": 200 },
        "data": {
          "type": "ai-studio/human-decision",
          "icon": "UserCheck",
          "segments": [],
          "properties": {
            "label": "Review",
            "description": "",
            "decisionRequest": {
              "version": 1,
              "actions": [
                { "name": "complete", "label": "Complete", "effect": "resume", "port": "source:inner:complete" },
                { "name": "incomplete", "label": "Incomplete", "effect": "resume", "port": "source:inner:incomplete" },
                {
                  "name": "reject",
                  "label": "Reject",
                  "effect": "reject",
                  "port": "source:inner:rejected",
                  "reasonRequired": true
                }
              ],
              "schema": { "type": "object", "properties": {} }
            }
          }
        }
      },
      {
        "id": "done-1",
        "type": "node",
        "position": { "x": 700, "y": 100 },
        "data": {
          "type": "ai-studio/visualize",
          "icon": "Eye",
          "segments": [],
          "properties": { "label": "Complete", "description": "", "mode": "json" }
        }
      },
      {
        "id": "hold-1",
        "type": "node",
        "position": { "x": 700, "y": 300 },
        "data": {
          "type": "ai-studio/visualize",
          "icon": "Eye",
          "segments": [],
          "properties": { "label": "Incomplete", "description": "", "mode": "json" }
        }
      }
    ],
    "edges": [
      {
        "id": "e-trigger-review",
        "source": "trigger-1",
        "sourceHandle": "source",
        "target": "review-1",
        "targetHandle": "target",
        "type": "labelEdge",
        "data": {}
      },
      {
        "id": "e-review-done",
        "source": "review-1",
        "sourceHandle": "source:inner:complete",
        "target": "done-1",
        "targetHandle": "target",
        "type": "labelEdge",
        "data": {}
      },
      {
        "id": "e-review-hold",
        "source": "review-1",
        "sourceHandle": "source:inner:incomplete",
        "target": "hold-1",
        "targetHandle": "target",
        "type": "labelEdge",
        "data": {}
      }
    ]
  }
}
```

With the backend on 3001 and a worker running (`pnpm infra:up`, then `pnpm dev:backend` and `pnpm dev:worker`, or `pnpm dev:ai-studio` for all three):

```bash
WF=$(curl -s -X POST localhost:3001/api/workflows -H 'content-type: application/json' -d @review.json | jq -r .id)
curl -s -X POST localhost:3001/api/workflows/$WF/publish > /dev/null
RUN=$(curl -s -X POST localhost:3001/api/workflows/$WF/execute -H 'content-type: application/json' \
  -d '{"sourceVersion":"published","triggerPayload":{"input":"Case 48213"}}' | jq -r .executionId)
curl -s localhost:3001/api/executions/$RUN | jq .status
# "waiting", once the node has parked; repeat until it is
curl -s -X POST localhost:3001/api/executions/$RUN/decision -H 'content-type: application/json' \
  -d '{"nodeId":"review-1","attempt":1,"action":"incomplete"}' | jq .effect
# "resume"
curl -s localhost:3001/api/executions/$RUN | jq '{status, outcome}'
# { "status": "completed", "outcome": null }: the run took the incomplete branch and no outcome was declared; repeat until it is
```

A second run decided with `"action":"complete"` takes the other branch; one decided with `"action":"reject"` needs a `reason` and ends with `"outcome": "rejected"`. AI Studio opens the workflow at `?workflowId=$WF` and the run at `?executionId=$RUN`: the canvas draws one handle per routed action, and the decision form offers every `resume` action, the first as its primary button, and each action that sets `reasonRequired` through a dialog that asks for a reason.

## Starting a run: `POST /api/workflows/:id/execute`

The route stores the run as `pending`, asks the engine to start it, and answers `202 { executionId, status, streamUrl }`. The worker never hears of a run the engine did not start. So when the engine does not take the start (it is unreachable, or it refuses), the route closes the run itself and answers `503 { code: 'execution_start_failed', message, executionId }`. The row becomes `failed` if it is still `pending`, or still `cancelling` from a Stop sent during the start. The message is fixed. The engine's own error can name internal hosts, so it goes only to the log and to the row's `error_message`. A start the engine took but never confirmed, even after the Temporal client's retries of the start, ends one of two ways. If the worker has already moved the row, the route sees that and answers `202` as for a confirmed start. If the route's write lands first, which a Stop sent during the start ensures unless the run has already finished, the run goes on under a row that is already `failed` (follow-up: run-claim-at-start).

If the route cannot write the row at all, it still answers `503` with the `executionId`. The row keeps its status (`pending` or `cancelling`), and if the engine did take the start, the worker moves it on as usual.

## Listing executions: `GET /api/executions`

Newest first, filtered and paged. Query: `status` (one `ExecutionStatus`), `workflowId` (a UUID), `limit` (default 50, capped at 200; a larger value is clamped, not refused), `cursor` (opaque, taken from the previous page's `nextCursor`). Success: `200 { items, nextCursor }`, `nextCursor` is `null` on the last page. Items carry summary fields only (`id`, `workflowId`, `sourceVersion`, `status`, `startedAt`, `finishedAt`, `createdAt`): no snapshot, no trigger payload, no outputs. Authorization is `executions:list` on `{ kind: 'executions' }`, checked before the query string is read. With a tenant context the list holds the caller's rows plus untenanted rows, the stream route's rule applied as a filter; without one, every row. An empty value counts as absent. Paging is keyset on `(date_trunc('milliseconds', created_at), id)`, not on the raw column: the cursor carries the millisecond `createdAt` the client saw, so both sides of the comparison are truncated the same way. A run submitted between two requests lands on top and never repeats or shifts the pages that follow. A run whose insert committed after a page was read but whose `created_at` predates the cursor is returned mid-walk, on a later page — the predicate only asks for rows older than the cursor. The reverse is the case a walk cannot show: a row whose `created_at` is newer than the cursor stays invisible until the client restarts from a fresh first page. No index serves this order: every page sorts the whole matching set, and `status` or `workflowId` narrow what is scanned but not what is sorted. The two-argument `date_trunc` used here depends on the session `TimeZone` and is therefore STABLE, so it cannot appear in an expression index; the three-argument `date_trunc('milliseconds', created_at, 'UTC')` is IMMUTABLE and returns the same values, so switching to it allows an index on `(date_trunc('milliseconds', created_at, 'UTC'), id)`. Storing `created_at` as `timestamptz(3)` is the other route; it rounds where the current key truncates, so a cursor minted before that migration repeats one row once (follow-up: executions-created-at-millis). A cursor minted under one filter stays valid under another.

| Status | Code                  | When                                                                                                                                    |
| ------ | --------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| 400    | `invalid_status`      | Not an `ExecutionStatus`; a typo never yields an empty list                                                                             |
| 400    | `invalid_workflow_id` | Not a UUID                                                                                                                              |
| 400    | `invalid_limit`       | Not a positive integer                                                                                                                  |
| 400    | `invalid_cursor`      | Not a canonical `<ISO timestamp>\|<UUID>` pair in base64url: the cursor is an opaque window position, validated on shape, not on origin |
| 400    | `tenant_required`     | A tenant context resolved without an id: a broken `TenantContextPort` adapter, refused rather than read as single-tenant                |

Under the `AllowAllAuthPort` the route answers `403 listing_disabled` unless `ENABLE_WB_LISTING=true`, like `GET /api/workflows`; see [Environment](#environment).

## The graph a run executed: `GET /api/executions/:id/snapshot`

Success: `200 { workflowId, sourceVersion, snapshot }`. `snapshot` is the workflow JSON the execute route copied into the run, as it was stored: editing or publishing the workflow afterwards leaves it unchanged. It is a route of its own, not a field of `GET /api/executions/:id`, because pollers call that one. Authorization is `executions:read` on `{ kind: 'execution', executionId }`, the same as `GET /api/executions/:id`, checked before the id is read.

| Status | Code                  | When                |
| ------ | --------------------- | ------------------- |
| 404    | `execution_not_found` | No run with this id |

## Running individual processes

For debugging, the parts that `pnpm dev:ai-studio` orchestrates can also be run separately:

```bash
pnpm infra:up                                              # Postgres + Temporal
pnpm dev:backend                                           # Hono on port 3001
pnpm dev:worker                                            # Temporal worker
pnpm --filter @workflow-builder/ai-studio dev              # Frontend on port 4201
```

| Service            | URL                   |
| ------------------ | --------------------- |
| AI Studio frontend | http://localhost:4201 |
| Demo frontend      | http://localhost:4200 |
| Backend API        | http://localhost:3001 |
| Temporal UI        | http://localhost:8233 |

## Environment

`apps/backend/.env` and `apps/execution-worker/.env` both consume:

```env
DATABASE_URL=postgresql://wb:wb@127.0.0.1:5432/workflow_builder
TEMPORAL_ADDRESS=127.0.0.1:7233
```

Both also read `AI_API_KEY`, `AI_BASE_URL` and `AI_MODEL` — all three or none, through
[`@workflow-builder/ai-config`](../../packages/ai-config/README.md), which is the canonical description
of that contract. Each side degrades on its own when they are missing: the backend's AI adapt endpoint
returns 501, and the worker runs everything except AI Agent nodes. See
[`apps/execution-worker/README.md`](../execution-worker/README.md).

When `server.ts` runs the `AllowAllAuthPort`, the two collection routes, `GET /api/workflows` and `GET /api/executions`, answer `403 listing_disabled` unless `ENABLE_WB_LISTING=true`: a workflow or a run is then private only while its random id stays unlisted, so a forgotten variable must not list every id. With any other `AuthPort` the variable is not read, and the port authorizes `workflows:list` and `executions:list` itself. The local `.env.example` sets it; the deploy leaves it unset. A new collection route goes into `LISTING_PATHS` in `src/middleware/listing-guard.ts`.

`ALLOWED_ORIGINS` lists the browser origins the API answers cross-origin calls from, comma-separated (`http://127.0.0.1:4201,http://localhost:4201`; each entry is reduced to its origin, and one that is not a URL stops the boot). Unset admits every origin, which suits local development with the frontend on another port, and logs a warning at boot; an empty value admits none, which is what the reference deployment sets because nginx serves the SPA and `/api` on one origin. The responses also carry the headers a scanner grades on (`src/middleware/security-headers.ts`): a Content Security Policy that lets nothing load or frame the API, `nosniff`, `X-Frame-Options: DENY` and HSTS, the last on the assumption that TLS terminates in front of the backend. The SPA's own policy is documented in [`deploy/ai-studio/README.md`](../../deploy/ai-studio/README.md), "Security headers".

`RATE_LIMIT_EXECUTE_PER_MINUTE` and `RATE_LIMIT_EXECUTE_PER_DAY` cap, per client address, how often `POST /api/workflows/:id/execute` and `POST /api/visualize/adapt` are accepted; the two routes share one count, and a request over either cap answers `429 rate_limited` with `Retry-After`. Both default to `0`, which leaves the limit off, as local development wants; the reference deployment sets 10 and 50. The counters live in this process's memory.

`TRUST_PROXY` says where the client's address comes from, for the rate limit and for Turnstile's `remoteip`. Unset, empty, `false` or `0` takes the address of the socket, which is right when clients reach the backend directly. A number says how many proxies in front write `X-Forwarded-For`, and the backend takes the entry that many places from the right end of the header; `true` means `1`. Any other value stops the boot. A chain shorter than the number, or an entry that is not an address, logs one warning: the rate limit then counts by the socket address, which is the proxy, and Turnstile gets no `remoteip`. Too low a number, or none behind a proxy, gives every client the proxy's address, for the rate limit and for Turnstile alike. Too high a number lets a client choose its own address: [`deploy/ai-studio/README.md`](../../deploy/ai-studio/README.md), "Behind a proxy", has the value for each ingress. Any value above `0` also turns HSTS on, on the assumption that the proxy terminates TLS.

### Connecting to a secured Temporal cluster

The defaults above open a plaintext connection to the bundled dev cluster. Everything about the
connection is env-driven, so a hardened cluster or Temporal Cloud needs no code change. The
variables are read and validated by [`@workflow-builder/temporal-connection`](../../packages/temporal-connection/README.md),
the same code the worker uses:

| Var                      | Purpose                                                      | Default       |
| ------------------------ | ------------------------------------------------------------ | ------------- |
| `TEMPORAL_NAMESPACE`     | Namespace to use. Must match the worker's                    | `default`     |
| `TEMPORAL_TLS`           | `true` requires TLS, `false` asserts plaintext, empty infers | empty (infer) |
| `TEMPORAL_API_KEY`       | API key auth (Temporal Cloud). Implies TLS                   | —             |
| `TEMPORAL_TLS_CA_PATH`   | PEM for a private certificate authority                      | —             |
| `TEMPORAL_TLS_CERT_PATH` | Client certificate for mTLS. Set with the key                | —             |
| `TEMPORAL_TLS_KEY_PATH`  | Client private key for mTLS. Set with the certificate        | —             |

Any credential turns TLS on by itself, so `TEMPORAL_TLS` only has to be set to force TLS with no
credentials, or to assert plaintext. Contradictory combinations — half an mTLS pair, an API key
together with a client certificate, or credentials alongside `TEMPORAL_TLS=false` — are rejected
with an explanatory error at startup, rather than being silently ignored. The connection itself is
opened on the first run, so booting does not require Temporal to be reachable.

For Temporal Cloud, set `TEMPORAL_ADDRESS` to `<namespace>.<accountId>.tmprl.cloud:7233`,
`TEMPORAL_NAMESPACE` to `<namespace>.<accountId>`, and `TEMPORAL_API_KEY` to your key.

The namespace must already exist on the cluster; a missing one stops the worker at boot with
`Namespace <name> is not found`. The bundled dev cluster registers only `default`, so to try
another namespace locally, create it first:

```bash
docker compose -f apps/backend/docker-compose.yml exec temporal \
  temporal operator namespace create --address temporal:7233 --namespace <name>
```

## Scripts

All scripts run from the monorepo root. Grouped by purpose:

### Bootstrap

| Script      | What it does                                                              |
| ----------- | ------------------------------------------------------------------------- |
| `preflight` | Verify Node / pnpm / Docker / ports / `.env` files. `--json` for tooling. |
| `setup:env` | Copy `.env.example` → `.env` for backend and worker (won't overwrite).    |

### Dev (running apps)

| Script          | What it does                                                                                             |
| --------------- | -------------------------------------------------------------------------------------------------------- |
| `dev`           | Default — runs `dev:demo` (lightweight, no backend)                                                      |
| `dev:demo`      | Demo frontend only (Vite + typecheck watch); no backend dependency                                       |
| `dev:ai-studio` | Orchestrator — starts infra, waits for Temporal, then backend + worker + AI Studio frontend concurrently |
| `dev:backend`   | Backend only (Hono server with `tsx watch`)                                                              |
| `dev:worker`    | Execution worker only (Temporal worker with `tsx watch`)                                                 |
| `dev:docs`      | Docs site (Astro)                                                                                        |

### Infra (Docker lifecycle)

| Script       | What it does                                                                                   |
| ------------ | ---------------------------------------------------------------------------------------------- |
| `infra:up`   | Starts Postgres + Temporal + Temporal UI via docker compose                                    |
| `infra:down` | Stops and removes the containers                                                               |
| `infra:wait` | Polls the Temporal server through the UI until it answers (used internally by `dev:ai-studio`) |

### Database (Drizzle)

| Script        | What it does                                 |
| ------------- | -------------------------------------------- |
| `db:generate` | Generate a new migration from schema changes |
| `db:migrate`  | Apply pending migrations to the database     |

### Builds

| Script            | What it does                                       |
| ----------------- | -------------------------------------------------- |
| `build`           | Build the demo frontend                            |
| `build:ai-studio` | Build the AI Studio frontend                       |
| `build:lib`       | Build the SDK as a library                         |
| `build:docs`      | Build the docs site                                |
| `preview-build`   | Build + run a preview server for the demo frontend |

### Quality

| Script      | What it does                                         |
| ----------- | ---------------------------------------------------- |
| `lint`      | ESLint across all workspaces                         |
| `lint:fix`  | ESLint with `--fix`                                  |
| `format`    | Prettier write across the repo                       |
| `typecheck` | `tsc --noEmit` across workspaces                     |
| `test`      | Frontend tests (Vitest)                              |
| `check`     | Lint + typecheck + format + knip (full quality gate) |

### Git hooks (invoked by Husky, not meant to run manually)

| Script       | What it does                                      |
| ------------ | ------------------------------------------------- |
| `pre-commit` | Runs `lint-staged` on staged files                |
| `pre-push`   | Runs format + knip before allowing push           |
| `prepare`    | Installs husky hooks (auto-run on `pnpm install`) |
