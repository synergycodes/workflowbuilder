# Workflow Builder

Visual workflow editor SDK (React) with a reference backend and Temporal-based execution. Monorepo with pnpm workspaces.

## Quick Reference

Three onboarding paths (A installs from npm; B, C run the repo locally). README "Get started" covers all three. Path A ("Embed the SDK") installs `@workflowbuilder/sdk` from npm; the README has install + a minimal snippet, and the full guide lives in the [docs site](https://www.workflowbuilder.io/docs/get-started/quick-start/wb-as-react-component/).

| Command                                    | Path | What it does                                                                                               |
| ------------------------------------------ | ---- | ---------------------------------------------------------------------------------------------------------- |
| `pnpm preflight`                           | B/C  | Verify Node / pnpm / Docker / ports / `.env` files. Add `--json` for agents                                |
| `pnpm dev` / `pnpm dev:demo`               | B    | Demo (UI only, port 4200) and the SDK watcher. No backend, no Docker                                       |
| `pnpm infra:up`                            | C    | Start Postgres + Temporal in Docker. Required before backend/worker                                        |
| `pnpm -F backend db:migrate`               | C    | Apply Drizzle migrations out-of-band (backend also auto-migrates on boot)                                  |
| `pnpm dev:ai-studio`                       | C    | Full stack: infra + SDK watcher + backend (3001) + worker + AI Studio frontend (4201)                      |
| `pnpm dev:sdk`                             | -    | SDK watch build into `packages/sdk/dist`. `pnpm dev:demo` and `pnpm dev:ai-studio` already start it        |
| `pnpm dev:backend`                         | C    | Backend only (debug). Needs infra up                                                                       |
| `pnpm dev:worker`                          | C    | Execution worker only (debug). Needs infra up                                                              |
| `pnpm infra:down`                          | C    | Stop the Docker stack                                                                                      |
| `pnpm dev:docs`                            | -    | Docs site (Astro + Starlight)                                                                              |
| `pnpm build:lib`                           | -    | Build the publishable chain: `ui-tokens` -> `ui` -> SDK (`build:ui` does the first two)                    |
| `pnpm --filter @workflowbuilder/mcp build` | -    | Build the docs MCP server; `.mcp.json` starts `wb-docs` from its gitignored `dist/`                        |
| `pnpm build:temporal`                      | -    | Build `@workflowbuilder/temporal` (also built on install via its `prepare`)                                |
| `pnpm build`                               | -    | Build the demo app                                                                                         |
| `pnpm test`                                | -    | Run tests in every workspace that defines a `test` script (`pnpm -r test`)                                 |
| `pnpm e2e`                                 | -    | AI Studio browser tests on the full stack with a fake LLM. Needs `pnpm e2e:db:up` once (Postgres, 5442)    |
| `pnpm e2e:packages`                        | -    | Packs the SDK and the UI library, installs both into a consumer app outside the repo, tests it in Chromium |
| `pnpm check`                               | -    | Lint + Stylelint + typecheck + format + deploy Dockerfile air-gap guard                                    |
| `pnpm release:version <pkg>`               | -    | Maintainer: consume one published package's changesets (computes `changeset version --ignore …`)           |
| `pnpm release:tag <pkg>`                   | -    | Maintainer: create and push `@workflowbuilder/<pkg>@X.Y.Z` from the tip of `release`. The push publishes   |

Path B is UI-only and does not need Docker. Path C requires `pnpm infra:up` before backend/worker can start; the backend applies pending migrations automatically at boot.

App builds and dev servers consume the prebuilt `packages/ui/dist` (created on install). After editing `packages/ui/src`, run `pnpm build:ui` (or keep `pnpm --filter @workflowbuilder/ui dev` watching) - app commands do not rebuild it.

The same applies to `@workflowbuilder/temporal`: the worker and the backend import its built `dist`, so after editing `packages/temporal/src` run `pnpm build:temporal` (or keep `pnpm --filter @workflowbuilder/temporal dev` watching) before `pnpm dev:worker` picks the change up.

The SDK works the same way. Demo and AI Studio import `@workflowbuilder/sdk` through its package `exports`, so they run `packages/sdk/dist`, the build that gets published, in dev and in production builds. `pnpm dev:demo` and `pnpm dev:ai-studio` start the SDK watcher (`pnpm dev:sdk`) next to the app: after a save in `packages/sdk/src` the app reloads in about 4-5 seconds (a change to a global stylesheet alone updates without one; a `*.module.css` edit renames its classes in the JavaScript, so it reloads), and the declarations follow a few seconds later. Run `pnpm dev:sdk` yourself only when you start an app some other way. Without the watcher running, or after switching branches, run `pnpm build:lib` before `pnpm typecheck`, `pnpm test`, an app build or `pnpm e2e`: they read `packages/sdk/dist` and do not rebuild it.

The `dist` an app runs is the SDK's production build, also in the dev server: the store devtools and the SDK's development-only checks (`import.meta.env.DEV`) are off.

`WB_SDK_SOURCE=1 pnpm dev:demo` (or `dev:ai-studio`) serves the SDK from source with HMR instead, for quick visual work or when you need those checks. It is best effort: no guarantee that it matches the published package, types still come from `dist`, and `vite build` ignores the flag. Check the result in the default mode before pushing.

`pnpm e2e:packages` checks the shape customers install: it packs `@workflowbuilder/sdk` and `@workflowbuilder/ui`, installs them as two separate packages into a consumer app outside the repo, and drives it in Chromium (`apps/e2e/README.md`). CI runs it on every PR.

### Agent signals

Long-running processes already emit stable log lines that scripts and agents can grep for:

| Process              | Ready signal                                                                                                                                                                                                                                                                                                                                                                       |
| -------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm dev:demo`      | `VITE vX.Y.Z  ready in NNN ms` and `Local:   http://localhost:4200/`, with `[demo]` and `[sdk]` prefixes                                                                                                                                                                                                                                                                           |
| `pnpm dev:sdk`       | `sdk dist ready`, after every rebuild of `dist`, declarations included. `sdk dist failed` when a rebuild fails: the app keeps the last good build and shows no error. `sdk watcher already running` when another watcher owns `dist`: this one waits, then `sdk watcher taking over` when that one ends. `sdk dist stale` names a file saved during the first build: save it again |
| `pnpm dev:backend`   | `backend listening` (structured: `{"component":"backend","url":"..."}`)                                                                                                                                                                                                                                                                                                            |
| `pnpm dev:worker`    | `execution worker started` (structured: `{"taskQueue":"workflow-execution"}`)                                                                                                                                                                                                                                                                                                      |
| `pnpm dev:ai-studio` | The backend, worker, SDK and Vite lines above, interleaved with `[backend]`, `[worker]`, `[sdk]`, `[ai-studio]` prefixes                                                                                                                                                                                                                                                           |
| `pnpm infra:wait`    | `Temporal ready`                                                                                                                                                                                                                                                                                                                                                                   |

Grep for the message text only, not for a rendered sentence: the backend and worker log through a structured logger, so the fields arrive as JSON after the message and their order is not guaranteed. These lines are lowercase.

`pnpm preflight --json` returns `{ ok: boolean, checks: [{ name: string, status: 'pass' | 'warn' | 'fail', detail: string }] }` for programmatic inspection. Top-level `ok` is `true` when no check has `status: 'fail'`.

## Monorepo Structure

```
tools/              - Root dev scripts: preflight, setup:env, infra wait
deploy/
  ai-studio/        - Production deployment: Dockerfile (runtime/web), compose, nginx, README
apps/
  demo/             - Reference app consuming the SDK (React + Vite, port 4200)
  ai-studio/        - Reference AI workflow product (React + Vite, port 4201)
  backend/          - Hono REST + SSE server, Drizzle/Postgres, Temporal client (port 3001)
  execution-worker/ - Temporal worker built on @workflowbuilder/temporal: node executors + DB store (task queue: workflow-execution)
  docs/             - Astro + Starlight documentation site
  e2e/              - Playwright: AI Studio on the full stack with a fake LLM, and the packed SDK + UI in a consumer app (own ports; not in `pnpm test`)
  tools/            - @workflow-builder/tools workspace (decision-log collector, lint-staged config)
packages/
  ai-config/        - Private, source-only: the AI_API_KEY / AI_BASE_URL / AI_MODEL contract, one copy shared by backend and worker
  sdk/              - @workflowbuilder/sdk public package (WorkflowBuilder compound component, plugin API, components)
  ui/               - @workflowbuilder/ui published component library (Base UI), consumed by sdk/demo/ai-studio
  tokens/           - @workflowbuilder/ui-tokens private design-token build (style-dictionary), feeds packages/ui
  execution-core/   - Pure topological graph runner + node executor registry
  temporal/         - @workflowbuilder/temporal published Temporal Plugin (activities + workflow runner); bundles execution-core + types into its dist
  temporal-connection/ - Private, source-only: TEMPORAL_* env -> validated connection options + namespace, one copy shared by backend and worker
  mcp-server/       - @workflowbuilder/mcp published stdio MCP server (`wb-docs` in `.mcp.json`): searches the docs and the public SDK/UI/Temporal API, both snapshotted into its `dist/data` at build
  types/            - Shared TypeScript types
```

Where to put a new script: root `tools/` for plain Node scripts that run with `node` and no build step (bootstrap checks and the maintainer release commands; root devDependencies such as Changesets are fine); `apps/tools/` for tooling that needs TypeScript or workspace packages. `tools/` is outside the pnpm workspace, so `pr-check.yml` lints, formats and tests it with dedicated steps (`pnpm test:tools`).

## Per-workspace docs

Each workspace has its own context. Read the relevant file before extending a workspace.

| Workspace                      | Authoritative docs                                                                                                      |
| ------------------------------ | ----------------------------------------------------------------------------------------------------------------------- |
| `packages/sdk`                 | `packages/sdk/README.md`                                                                                                |
| `packages/ui`                  | `packages/ui/README.md` (+ `packages/ui/css-layers.md`, `packages/ui/built-css-pitfalls.md`)                            |
| `packages/tokens`              | `packages/tokens/README.md`                                                                                             |
| `packages/ai-config`           | `packages/ai-config/README.md`                                                                                          |
| `packages/execution-core`      | `packages/execution-core/README.md`                                                                                     |
| `packages/temporal`            | `packages/temporal/README.md` (+ `packages/temporal/activity-profiles.md`, `packages/temporal/event-history-labels.md`) |
| `packages/mcp-server`          | `packages/mcp-server/README.md`                                                                                         |
| `packages/temporal-connection` | `packages/temporal-connection/README.md`                                                                                |
| `apps/demo`                    | `apps/demo/CLAUDE.md`                                                                                                   |
| `apps/ai-studio`               | `apps/ai-studio/README.md`                                                                                              |
| `apps/backend`                 | `apps/backend/README.md`                                                                                                |
| `apps/execution-worker`        | `apps/execution-worker/README.md`                                                                                       |
| `apps/e2e`                     | `apps/e2e/README.md`                                                                                                    |

## Types & Aliases

Shared types: `packages/types/` (imported as `@workflow-builder/types/*`).
AI configuration contract: `packages/ai-config/` (imported as `@workflow-builder/ai-config`; `aiConfig()` tells backend and worker whether the LLM is configured and what is missing).
Temporal connection config: `packages/temporal-connection/` (imported as `@workflow-builder/temporal-connection`; `temporalConfig()` gives backend and worker their connect options and namespace).
Icons: the registry and `Icon` live in `packages/sdk/src/icon/` (exported from `@workflowbuilder/sdk`); the renderer for icon data is `Icon` in `packages/ui`. Glyphs come from `@iconify-icons/ph`; apps register the icons their data names through `<WorkflowBuilder.Root icons>`.
SDK: `packages/sdk/` (imported as `@workflowbuilder/sdk`).
UI: `packages/ui/` (imported as `@workflowbuilder/ui`; styles via `@workflowbuilder/ui/styles.css`, `/index.css`, `/tokens.css`).

## Local Infrastructure

`pnpm infra:up` starts:

- Postgres on `5432` (DB `workflow_builder`, user `wb`, pass `wb`) — app data
- Postgres on `5433` (DB `temporal`) — Temporal's own state store
- Temporal server on `7233` (gRPC)
- Temporal UI on http://localhost:8233

Backend reads `DATABASE_URL` and `TEMPORAL_ADDRESS`; defaults work out of the box. Pointing either app at a secured cluster or Temporal Cloud is env-only (`TEMPORAL_NAMESPACE`, `TEMPORAL_TLS`, `TEMPORAL_API_KEY`, `TEMPORAL_TLS_*_PATH`) - see `apps/backend/README.md` "Connecting to a secured Temporal cluster". `pnpm infra:down` stops everything.

## Code Quality

| Tool       | Command                       | Notes                                                                                                   |
| ---------- | ----------------------------- | ------------------------------------------------------------------------------------------------------- |
| ESLint     | `pnpm lint` / `pnpm lint:fix` | Per-workspace configs                                                                                   |
| Prettier   | `pnpm format`                 | Sorts imports via `@trivago/prettier-plugin-sort-imports`                                               |
| TypeScript | `pnpm typecheck`              | Per-workspace `tsconfig.json`                                                                           |
| Stylelint  | `pnpm lint:styles`            | Workspace CSS: every `var(--name)` must exist, see `packages/tokens/README.md`                          |
| Knip       | `pnpm knip`                   | Detects unused exports/dependencies. Run by hand: not part of `pnpm check` or CI                        |
| Vitest     | `pnpm test`                   | Runs in every workspace with a `test` script — recursive, so a new workspace is picked up automatically |
| Playwright | `pnpm e2e`                    | AI Studio end to end; starts and stops its own stack. Not part of `pnpm test` or `pnpm check`           |
| Playwright | `pnpm e2e:packages`           | The packed SDK and UI in a consumer app outside the repo. Needs the registry. Not part of `pnpm check`  |
| Full check | `pnpm check`                  | Run before PR                                                                                           |

### Code comments

Two things earn a comment. Nothing else does.

1. **What the code cannot show.** External behaviour (a zero timeout is treated as unset by the Temporal server), a constraint that lives elsewhere (this runs in the V8 sandbox, so no Node built-ins), a hazard with no visible trace (a node type named `constructor` resolves off `Object.prototype`).
2. **A decision other developers need, so it does not get lost.** Why the plugin accepts a value it never reads. Why this warns instead of throwing. Why a field is lifted out of `config`.

Even then, keep it to the fewest words that carry the fact. One line is the default, three the hard ceiling. If a comment would run longer, the explanation belongs in the workspace README or a `*.decision-log.md` next to the code, with the comment reduced to a pointer.

Do not comment what the next line does, that a change is correct, where a value came from, or how to use an API the README already shows. A test's name replaces its comment: write the non-obvious context only, never a restatement of the assertion. When a file header and an inline comment would say the same thing, keep the inline one.

### Referencing future work in code

This repo is public, but ticket IDs (`WB-123`) point to a private ClickUp — for external readers they are dead links. Never put ticket IDs in code comments, READMEs, or anything else that ships. Instead:

- Write the comment self-sufficiently: state the limitation and the direction of the fix in plain words.
- End it with a stable kebab-case slug naming the work: `(follow-up: temporal-payload-codec)`.
- Add a matching `Code marker: <slug>` line to the ClickUp task's description, so picking the task up later starts with `grep -r "follow-up: <slug>"` — grep survives file moves.
- Ticket IDs stay out of branch names, commit messages, PR titles, and PR descriptions too: they are public, and the IDs lead nowhere for external readers. Describe the change in plain words instead.

## Getting Started

If you're new to this repo and want to build your own consumer app or POC, follow this order:

1. **Bring up the stack once** to confirm everything works: run `pnpm preflight` first to verify Node / pnpm / Docker / ports / `.env` files, then `/wb.run-locally` (full stack with backend execution) or `pnpm dev:demo` (UI only, no LLM key needed). Open http://localhost:4200 to confirm the demo loads.
2. **Scaffold your own app**: `/wb.create-app <your-app-name>`. The skill is interactive — it asks for port, plugins, nodes, and templates to copy from demo. Pick a bare scaffold or seed it with whatever you want from demo's plugins/nodes/templates.
3. **Iterate inside your app** using the target-aware skills. They all ask which `apps/<X>/` to write into and default to your app once it exists:
   - `/wb.create-node <name>` — add a new UI node type
   - `/wb.create-plugin <name>` — add a new plugin (toolbar buttons, hooks, panels)
   - `/wb.create-template <name>` — add a starter diagram
4. **For executable nodes** (backend / Temporal): `/wb.add-execution-handler <type>`. The execution pipeline is shared across all consumer apps — you only register once. Make sure your app has either `ai-studio` (backend path) or `flow-runner` (in-browser path) plugin so the UI can actually invoke the executor.
5. **Run your app**: `pnpm dev:<your-app-name>` for UI-only, or see `/wb.run-locally` for the full-stack 3-terminal layout.

`apps/demo/` is the canonical reference for node anatomy, plugin patterns, and templates — open it to learn from, but **do not edit it**; build in your own `apps/<your-app-name>/` instead.

## Common Slash Commands

| Command                            | What it does                                                                                                                                                                                                        |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/wb.create-app <name>`            | Scaffold a new SDK-consuming frontend app under `apps/<name>/` — interactive (port, plugins/nodes/templates to seed from demo)                                                                                      |
| `/wb.create-node <name>`           | Scaffold a new UI node type — asks for target app (default `demo`)                                                                                                                                                  |
| `/wb.create-plugin <name>`         | Scaffold a new SDK plugin — asks for target app (default `demo`)                                                                                                                                                    |
| `/wb.create-template <name>`       | Scaffold a new diagram template — asks for target app (default `demo`)                                                                                                                                              |
| `/wb.add-execution-handler <type>` | Wire a node type into execution-core + worker registry (global pipeline, no target)                                                                                                                                 |
| `/wb.run-locally`                  | Bring up the stack — Path B (`pnpm dev:demo`) or Path C (infra + backend + worker + AI Studio frontend)                                                                                                             |
| `/wb.changeset <bump> "<summary>"` | Add a changeset for a published package (`patch` / `minor` / `major`) — required before merging consumer-visible changes to `packages/sdk/**`, `packages/ui/**`, `packages/temporal/**` or `packages/mcp-server/**` |

### Releasing the `@workflowbuilder/*` packages

Four workspaces publish to npm: `@workflowbuilder/sdk` (on npm), `@workflowbuilder/ui` (the component library, built on Base UI, on npm), `@workflowbuilder/temporal` (the Temporal Plugin, on npm) and `@workflowbuilder/mcp` (the docs MCP server for AI assistants, in `packages/mcp-server`). `@workflowbuilder/mcp` is publishable but not on npm yet. The first version of a new package is published by hand, because npm cannot register a trusted publisher for a package that does not exist; see [`packages/RELEASE.md`](packages/RELEASE.md) § "First release of a new package". Everything else under `apps/` and `packages/` is `private: true`, and Changesets skips it through `privatePackages` in `.changeset/config.json`. There is no `ignore` list on purpose: Changesets refuses the CLI `--ignore` flag while one exists, and `pnpm release:version` depends on that flag. Each package publishes via its own scoped release tag (`@workflowbuilder/sdk@X.Y.Z`, `@workflowbuilder/ui@X.Y.Z`, `@workflowbuilder/temporal@X.Y.Z`, `@workflowbuilder/mcp@X.Y.Z`) and its own workflow (`release-sdk.yml`, `release-ui.yml`, `release-temporal.yml`, `release-mcp.yml`), and each is released on its own: `pnpm release:version <pkg>` consumes only that package's changesets, `pnpm release:tag <pkg>` pushes only that package's tag. Never run bare `pnpm changeset version` or `pnpm changeset tag`. See `packages/RELEASE.md`.

**`@workflowbuilder/mcp` ships a snapshot of the docs and the public API.** Its build copies `apps/docs`, the package READMEs and the TypeDoc output of sdk/ui/temporal into `dist/data`, so release it together with them (`pnpm release:version sdk mcp`, with a patch changeset for `@workflowbuilder/mcp`); `release:version` refuses mcp while any of the three has pending version changes left out of the release. The server must not import the build-time loaders in `src/corpus/load-docs.ts`: their parsers are devDependencies. See `packages/RELEASE.md` and `packages/mcp-server/README.md`.

**`@workflowbuilder/temporal` declares every `@temporalio/*` package its `dist` imports as a peer and lists none of those in its own `devDependencies`.** pnpm installs a missing peer as an ordinary dependency of the package, and that survives the `--prod` install in `deploy/ai-studio/Dockerfile`. A peer that is also a devDependency counts as satisfied, `--prod` then removes it, and the production image fails at import time while every local install works and pnpm prints no warning. The packages the tests alone use (`@temporalio/common`, `@temporalio/testing`, `@temporalio/worker`) belong in its devDependencies. `@temporalio/worker` is also an optional peer, because a consumer that runs a Worker supplies it, but nothing in `dist` imports it, so `--prod` dropping it costs nothing.

**Changesets for bundled execution packages.** `@workflow-builder/execution-core` and `@workflow-builder/types` are private and source-only, and `@workflowbuilder/temporal` bundles both into its `dist` (they reach it through `packages/temporal/src/core-contract.ts`, the one file allowed to import them by relative path). A change in either that alters execution behaviour or the published types therefore needs a changeset for `@workflowbuilder/temporal` - that release is how it reaches consumers. A pure refactor needs none. `pr-check.yml` warns when those paths change without one.

**Changesets for `@workflowbuilder/temporal` follow the SDK rules.** `pr-check.yml` warns when `packages/execution-core` or `packages/types` change without a changeset for it.

**Commit format is enforced.** Every commit goes through `commitlint` via the `commit-msg` husky hook — Conventional Commits format only (`<type>(<scope>): <subject>`, types from `feat / fix / perf / refactor / docs / test / chore / build / ci / style / revert`). Bad messages are rejected before they land in git history.

**Daily change to a published package** (the SDK below; `ui` and `temporal` follow the same steps with their own paths):

1. Edit `packages/sdk/**`, run tests/typecheck locally.
2. **Add a changeset** with `/wb.changeset <patch|minor|major> "<summary>"`. Required for any consumer-visible change. Skip only for changes that don't ship in `dist/` (e.g. `eslint.config.mjs`, internal tests, source-only comments). Keep it to 1-2 plain sentences: the consumer-visible change plus any migration note - changesets become the public CHANGELOG, so no rationale, investigation history, or noise (that belongs in the commit message and PR). A breaking change is its own `major` changeset that starts with `**Breaking.**`, with a section in the upgrade guide, and it removes the old API in the same release instead of keeping it next to the new one; see `packages/RELEASE.md`.
3. Commit code + changeset together with a Conventional Commits message:
   ```
   git add packages/sdk/... .changeset/<slug>.md
   git commit -m "fix(sdk): zustand store identity leak"
   ```
4. Open PR to `main`. The changeset file is part of the PR diff — reviewer sees the declared bump alongside the change.

**Dependabot pull requests** (`.github/dependabot.yml`). Dependabot cannot write a changeset, so the reviewer adds one before merging whenever the update changes what a published package ships. A security update moves only the vulnerable package: when it touches a set the `pnpm-workspace.yaml` catalog comments tie together, move the rest of the set on the same branch. Node is excluded on purpose and moves by hand. See `packages/RELEASE.md` § "Dependabot pull requests".

**`<WorkflowBuilder.Root>` props live on three surfaces.** The type in `packages/sdk/src/workflow-builder-root/workflow-builder-root.types.ts` is the source of truth; the `/api/core/workflowbuilderrootprops/` reference is generated from its JSDoc and never drifts. Two hand-written tables mirror it: `packages/sdk/README.md` (npm landing) and `apps/docs/src/content/docs/guides/configuring-the-editor.md` (docs guide). When you add, rename, or remove a prop, update both tables in the same change. Descriptions may differ per surface (the README leans on gotchas, the guide on how / when); the set of prop names must match.

**Release moment** (maintainer, not Claude):

1. On `main`, `pnpm release:version <pkg> --dry-run` shows the version the pending changesets add up to. Cut `release-<pkg>-X.Y.Z` and run `pnpm release:version <pkg>`. It bumps only `packages/<pkg>/package.json`, regenerates its `CHANGELOG.md` (reformat it into Keep a Changelog style before committing, see [`packages/RELEASE.md`](packages/RELEASE.md) § "Reformat the generated CHANGELOG section"), deletes only the changesets that named `<pkg>`.
2. Open PR `release-<pkg>-X.Y.Z` → `release`, review the diff, merge.
3. On the tip of `release`: `pnpm release:tag <pkg>`. It checks the state, asks, then creates and pushes `@workflowbuilder/<pkg>@X.Y.Z`.
4. GitHub Action triggered by the tag runs lint + typecheck + test + `pnpm publish --provenance` (authenticated via npm Trusted Publisher / OIDC, no `NPM_TOKEN` stored anywhere) + creates a GitHub Release.
5. Sync back: `git checkout main && git merge release && git push` so main picks up the bumped version + clean `.changeset/`.

Tags are scoped per package (`@workflowbuilder/sdk@X.Y.Z`, `@workflowbuilder/ui@X.Y.Z`, `@workflowbuilder/temporal@X.Y.Z`, `@workflowbuilder/mcp@X.Y.Z`); each package has its own tag-triggered workflow (`release-sdk.yml`, `release-ui.yml`, `release-temporal.yml`, `release-mcp.yml`). The earlier single-package `v*` scheme was retired when `@workflowbuilder/ui` became publishable. See `packages/RELEASE.md` § "Why these decisions".

`@workflowbuilder/temporal` additionally carries a replay contract: a workflow can wait in Event History for days, so a patch or minor release must still replay a history recorded by an older version. Breaking that is a major, with a note to drain in-flight runs. See `packages/temporal/README.md` § "Versioning and replay". Each release of it records the replay histories under the new version inside the release PR (`packages/RELEASE.md` § "Release procedure").

Canonical procedure with edge cases and rollback: [`packages/RELEASE.md`](packages/RELEASE.md).

### Maintaining `/wb.*` skills

The skills under `.claude/commands/wb.*.md` mix three kinds of content:

1. **Structural rules** (e.g. "node folder needs 4 files", "Required template fields") — domain knowledge, stable across SDK versions.
2. **Pointers to canonical reference** (e.g. "see `apps/demo/src/app/data/nodes/action/`") — auto-up-to-date because the file itself is the source of truth.
3. **Inline TypeScript snippets** (plugin skeletons, app.tsx scaffolds, executor templates) — **snapshots** that drift as the SDK evolves.

When executing a skill, if a snippet contradicts the canonical reference (or the live SDK source), **canonical wins**. Snippets are starting points; live code is truth.

**Self-heal**: if you spot drift while executing a skill, refresh the affected snippet in the skill file as part of your change. Bundle it with the user's task in the same commit (or a follow-up commit titled `docs: refresh /wb.<name> snippet for <change>`). Frequent small refreshes are healthy — stale snippets accumulate friction.
