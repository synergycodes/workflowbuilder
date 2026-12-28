# Deploying AI Studio

Self-contained, portable deployment of the AI Studio stack. Runs on
any Docker host — an Azure VM, AWS, on-prem — with no cloud-specific glue.

## What runs

| Service       | Image                          | Role                                                                   | Exposed                  |
| ------------- | ------------------------------ | ---------------------------------------------------------------------- | ------------------------ |
| `web`         | `ai-studio-web` (nginx)        | Serves the SPA, proxies `/api` to the backend                          | `${WEB_PORT}` (only one) |
| `backend`     | `ai-studio-runtime`            | Hono REST + SSE event stream; calls the LLM for `/api/visualize/adapt` | internal                 |
| `worker`      | `ai-studio-runtime`            | Temporal worker, runs the nodes; AI Agent nodes call the LLM           | internal                 |
| `temporal`    | `temporalio/auto-setup` pinned | Workflow engine                                                        | internal                 |
| `app-db`      | `postgres:16.16`               | Workflow snapshots + execution events                                  | internal                 |
| `temporal-db` | `postgres:16.16`               | Temporal's own state store                                             | internal                 |
| `temporal-ui` | `temporalio/ui` pinned         | Debug only (`--profile debug`)                                         | `127.0.0.1:8233`         |

The three Temporal rows come from
[`docker-compose.override.yml`](docker-compose.override.yml), which compose
applies on top of [`docker-compose.yml`](docker-compose.yml) by default. The base
file alone has no cluster: the apps connect to whatever `TEMPORAL_ADDRESS` names
and depend only on `app-db` — see "Pointing at a different Temporal".

Both images build from one Dockerfile (`deploy/ai-studio/Dockerfile`) with the
repo root as context. Backend and worker share a single image and differ only
in the compose `command`. Database migrations are applied by the backend at
boot (drizzle-orm's programmatic migrator) — there is no separate migration
service or step.

## Quick start

```bash
cd deploy/ai-studio
cp .env.example .env        # set AI_API_KEY to enable AI Agent nodes
docker compose up -d --build
```

First boot: the backend applies migrations and only then starts serving (its
healthcheck gates the worker). The worker crash-loops for ~30s until Temporal
finishes auto-setup — that's expected, `restart: unless-stopped` converges it.

Verify:

```bash
curl -s http://localhost:8080/api/health   # {"status":"ok"}
# open http://localhost:8080, run the "Sales Inquiry Pipeline" template
```

## Air-gapped / offline install

The host that runs the stack needs no internet access — but the machine that
builds the images does. The Dockerfile reaches the network in exactly three
places: pulling base images, installing pnpm itself, and `pnpm fetch` of the
package store. Every `RUN` after that fetch is `--network=none`, so BuildKit
cuts egress for the whole step — installs, lifecycle scripts and build
commands included (`--offline` alone would only stop pnpm's own resolver). A
step that needs the network fails every ordinary build, and
`pnpm check:offline-build` fails if a post-fetch step ever loses the flag or
adds a download of its own (`ADD <url>`, `COPY --from=<image>`,
`RUN --mount=…,from=<image>`), and when the `pnpm fetch` step runs anything
else.
That per-step guarantee is the enforceable one: a whole-build
`docker build --network none` cannot pass, because the pnpm bootstrap and
`pnpm fetch` need the registry by design. The Dockerfile also carries no
`# syntax=` directive, which would pull the build frontend from Docker Hub as
an unpinned fourth download; the guard rejects one, and the packing machine
needs Docker Engine 23 or later for the built-in frontend instead. So by
default, build on a connected machine and ship the images.

Shipping prebuilt images is the default air-gapped model, covered in steps 1-4.
A host that must build from source inside the gap can do so from a
customer-side registry mirror instead; see "Alternative: build from a registry
mirror". Either way the images are
platform-specific: the base images are, and so are the native packages pnpm
selects for the build platform during the image's install (esbuild behind
`tsx`, swc). The Temporal worker's Rust core is the exception — one package
carries the binary for every supported platform and picks at runtime — but the
rest means the images must be built for the destination platform; see the
platform note under step 1.

The air-gapped host needs exactly one thing preinstalled: Docker Engine with
the Compose v2 plugin (plus ~4 GB of disk for the loaded images). Compose v1
is end-of-life and these files are not tested with it.

### 1. Build and pack on a connected machine

```bash
cd deploy/ai-studio
./pack-offline.sh ~/ai-studio-offline   # any directory outside the checkout
```

The script builds both images, pulls the infra images and writes one directory
to ship. It refuses a directory inside the checkout: the repo root is the image
build context, so a bundle left there would be copied into the next build.

- `ai-studio-images.tar` (~1 GB): `ai-studio-runtime`, `ai-studio-web`,
  Postgres, Temporal and the Temporal UI (drop `--profile debug` from the
  script to leave the UI out and save ~100 MB)
- `ai-studio-images.tar.sha256`: checksum to verify on the host
- `ai-studio-images.manifest.txt`: `docker image inspect` of every image in
  the tarball — tags, registry digests, image IDs, platform. The compose files
  pin tags, not digests, so this file is the record of exactly which builds
  shipped; keep it with the bundle.
- `docker-compose.yml`, `docker-compose.override.yml`, `.env.example` and an
  empty `tls/` (the nginx config is already baked into the `web` image)

Build for the destination platform, not the packing machine's. On an ARM Mac
packing for an x86 host, put `DOCKER_DEFAULT_PLATFORM=linux/amd64` in front of
the script: `docker save` ships exactly what you built (slower under emulation,
but correct), and an image built for the wrong platform fails at container
start, not at load. The manifest's last column shows the platform of every
image in the tarball — check it before shipping. Packing for another platform
needs Docker Engine 28 or later (`docker save --platform`); the script checks
the Engine version before it builds anything.

### 2. Ship to the host

Move the bundle directory across the gap (USB drive, scp over the internal
network — whatever your process allows).

### 3. Verify, load and start on the host

```bash
cd ai-studio-offline                          # wherever you copied the bundle to
shasum -a 256 -c ai-studio-images.tar.sha256  # or: sha256sum -c ai-studio-images.tar.sha256
docker load -i ai-studio-images.tar
cp .env.example .env              # set AI_API_KEY, AI_BASE_URL, AI_MODEL — see "What still needs egress"
docker compose up -d --no-build   # --no-build: use the loaded images, never rebuild here
```

First boot behaves exactly as in Quick start: the backend applies migrations
before serving, and the worker crash-loops for ~30s until Temporal finishes
auto-setup.

### 4. Connect

Only the `web` container publishes a port. The backend, Temporal, and both
databases stay on the internal Docker network — you reach the API through the
nginx inside `web`, on the same port as the SPA:

```bash
# on the host itself
curl http://localhost:8080/api/health        # {"status":"ok"}
```

From another machine on the same network, open `http://<host-ip>:8080` in a
browser (the SPA calls `/api` on its own origin — there is no separate
backend address to configure). If the host answers locally but not from
outside, it's the host firewall: allow `WEB_PORT` (default 8080) in. The
default `WEB_BIND=0.0.0.0` already listens on all interfaces; set
`WEB_BIND=127.0.0.1` only when a host-level reverse proxy should be the sole
way in (see "TLS / going public").

### Alternative: build from a registry mirror

When policy requires building inside the network, point the two registry steps
at your npm mirror (Artifactory, Nexus, Verdaccio) with an `.npmrc` passed as a
build secret. Only those two steps mount it, so the token never lands in an
image layer; a build without the secret uses the public registry as above.
Keep credentials in the `_authToken` (or `_auth`) line, never in the
`registry=` URL: pnpm records that URL in `node_modules/.modules.yaml`, which
is part of the image.

```ini
# mirror.npmrc: keep it outside the checkout
registry=https://npm.example.internal/
//npm.example.internal/:_authToken=<token>
```

```bash
# from the repo root: it is the build context
for target in runtime web; do
  docker build --secret id=npmrc,src=/path/to/mirror.npmrc \
    -f deploy/ai-studio/Dockerfile --target "$target" -t "ai-studio-$target" .
done
cd deploy/ai-studio && docker compose up -d --no-build
```

The mirror must hold `pnpm@10.17.0` and every package in `pnpm-lock.yaml`,
including the native ones for the build platform (esbuild, swc). The base
images (`node`, `nginx`, Postgres, Temporal) come from your container registry,
for example through the Docker daemon's `registry-mirrors`. Every step after
`pnpm fetch` still runs with `--network=none`.

### Image versions

Every image this stack does not build itself is pinned to a version tag:
`node` and `nginx` in [Dockerfile](Dockerfile), Postgres in both compose files,
Temporal and its UI in
[docker-compose.override.yml](docker-compose.override.yml). All are exact
releases except `nginx`, pinned to its 1.31 minor line. Tags are not
digests: a base image can be rebuilt under the same tag, which is how it
receives OS security patches, so two packs made months apart can differ in
those layers. The manifest the script writes records the digests that actually
shipped, so a bundle is always traceable to its exact contents. Bump a tag in
the file that holds it; the Postgres tag appears in both compose files.

### What still needs egress

"Air-gapped" covers the install — nothing above pulls from a registry at
deploy time. At runtime the stack has three optional egress paths, each behind
one setting. Zero egress means all three are closed:

| Path                                | Destination                        | Closed when                                                                                                                                                                  |
| ----------------------------------- | ---------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| LLM calls (backend + worker)        | whatever `AI_BASE_URL` names       | `AI_BASE_URL` points at an OpenAI-compatible endpoint inside your network ("Pointing at a different LLM" under Configuration)                                                |
| AI Agent web-search tool (worker)   | `api.tavily.com`, not configurable | `TAVILY_API_KEY` is empty — agents with web search toggled on still run, just without the tool                                                                               |
| Turnstile bot check (SPA + backend) | `challenges.cloudflare.com`        | Always, in this deployment: the Dockerfile has no `VITE_TURNSTILE_SITE_KEY` build arg and compose passes no `TURNSTILE_SECRET_KEY`, so neither side ever contacts Cloudflare |

The SPA itself loads nothing external: Poppins is bundled with the build and
served as `/assets/*.woff2` by the `web` container, so the browser talks only
to that container.
With the pre-filled `AI_BASE_URL` (OpenRouter) the one required destination is
`openrouter.ai:443`; without it the stack runs and every ordinary node works,
while AI Agent nodes and the visualize route fail. On a restricted network,
allow-list that host.

## Spend safety (do not skip)

Two independent controls; both must be in place before the URL goes public:

1. **OpenRouter Guardrail** (hard $/day ceiling, no code involved):
   [openrouter.ai](https://openrouter.ai) → Settings → Guardrails → daily
   spend limit, e.g. **$5/day** (resets 00:00 UTC). When hit, OpenRouter
   rejects calls and the demo pauses — it cannot overspend. Keep the account
   balance low (~$20) as the absolute ceiling.
2. **Per-IP rate limit** (already on in this compose): defaults to 10
   executions/min and 50/day per IP, tunable via
   `RATE_LIMIT_EXECUTE_PER_MINUTE` / `RATE_LIMIT_EXECUTE_PER_DAY`. In-memory,
   single-replica by design; counters reset on backend restart. Behind an
   ingress it tells clients apart only once `TRUST_PROXY` is set: see
   ["Behind a proxy"](#behind-a-proxy-trust_proxy).

At the defaults, a worst case full Guardrail day costs $5; a typical
3-LLM-call template run on Mistral Small 3.2 costs ~$0.0004.

## TLS / going public

The `web` container speaks plain HTTP on the internal port. Pick one:

- **Existing ingress** (Azure Application Gateway or Front Door, an nginx that
  already routes your other web apps, Caddy): point it at `WEB_PORT` and make
  it the only way in. Set `WEB_BIND=127.0.0.1` if the ingress runs on the same
  host; otherwise let nothing but the ingress reach `WEB_PORT`. SSE caveat: the
  ingress must not buffer `/api/executions/*/stream` responses and needs a
  read timeout above 60s (the stream heartbeats every 15s).
- **Standalone VM**: run a host-level [Caddy](https://caddyserver.com)
  (`reverse_proxy localhost:8080` — automatic Let's Encrypt, SSE-safe out of
  the box) or certbot'd nginx in front, set `WEB_BIND=127.0.0.1`, and
  firewall everything except 80/443.

Keep 8233 (Temporal UI) and the Postgres ports unreachable from outside —
this compose never publishes them; don't undo that.

### Behind a proxy: `TRUST_PROXY`

Either choice puts a proxy in front of `web`, and the rate limit has to be told.
It needs each client's address, which behind proxies arrives in
`X-Forwarded-For`, a header the client can write too. A proxy that handles the
header puts its peer's address at the right end, so the backend counts
`TRUST_PROXY` entries from the right and takes that one: the entry your
outermost proxy wrote. Everything left of it is whatever the client sent.

Set `TRUST_PROXY` in `.env` to the number of proxies in front of the backend
that write the header, this stack's nginx included:

| In front of `web`                                                                   | `TRUST_PROXY`                                            |
| ----------------------------------------------------------------------------------- | -------------------------------------------------------- |
| Nothing                                                                             | `1` (the default)                                        |
| Caddy, default configuration                                                        | `2`                                                      |
| nginx that sets `X-Forwarded-For` to `$proxy_add_x_forwarded_for` or `$remote_addr` | `2`                                                      |
| nginx that does not set it                                                          | `1` (one shared bucket) until you add the line, then `2` |
| Azure Application Gateway                                                           | `2`                                                      |
| Azure Front Door                                                                    | `2`                                                      |
| Azure Front Door, then Application Gateway                                          | `3`                                                      |

Ubuntu's `/etc/nginx/proxy_params` carries the `$proxy_add_x_forwarded_for`
line, so an nginx site that includes it is covered. The nginx and Caddy rows
were observed against this stack's nginx; the Azure rows follow Microsoft's
documentation. For any other proxy the rule is the same: each one in front has
to append its peer's address to the header or replace the header with it, and
the value is how many do.

A wrong value fails in two different ways:

- **Too low** is safe but strict. The backend takes a proxy's address for the
  client's, so all visitors share one bucket and are throttled together. One
  client can then use up everyone's daily allowance, at the defaults in five
  minutes.
- **Too high** is not safe. The backend reads an entry the client wrote, so
  every request can claim a new address and get a fresh bucket. Never count a
  proxy that leaves the header alone: an nginx with no `X-Forwarded-For` line
  passes the client's header through and adds nothing of its own. A request
  whose header holds fewer entries than the value falls back to the socket
  address, so too high can look like too low until a client sends a longer
  header. The backend log helps tell them apart. Too low never logs
  `no client address at the trusted X-Forwarded-For position`. Too high does,
  and so do a request that reached the backend around the ingress and an entry
  that is not an address (see the IPv6 note below). It is logged once per
  backend start.

The count holds only for requests that pass every proxy it counts. One that
reaches `WEB_PORT` around the ingress arrives an entry short, so with
`TRUST_PROXY=2` the backend reads the entry that client wrote. Close that path:
`WEB_BIND=127.0.0.1` when the ingress is on the same host, a firewall rule for
`WEB_PORT` otherwise. Make it a rule outside the host, such as a cloud network
security group: Docker forwards published ports before ufw on the same host
filters them.

The same goes for every proxy in the count, not only the last one: each must
accept traffic only from the proxy in front of it. With Front Door, then
Application Gateway, and `TRUST_PROXY=3`, a client that calls the gateway
directly arrives an entry short and picks its own bucket. Let the gateway take
requests only from Front Door: for client traffic allow only the
`AzureFrontDoor.Backend` service tag in the network security group of its
subnet, keeping the
[rules the gateway itself needs](https://learn.microsoft.com/en-us/azure/application-gateway/configuration-infrastructure#network-security-groups),
and add a WAF custom rule that checks `X-Azure-FDID` against the ID of your
Front Door, because the service tag covers every Front Door profile and not
only yours.

Application Gateway writes each address with its port (`203.0.113.7:51234`).
The backend drops the port from an IPv4 address and from a bracketed IPv6 one.
In a bare IPv6 address followed by a port nothing marks where the address
ends, and the backend reads a wrong address or none at all. A gateway with an
IPv6 frontend therefore needs a rewrite rule that sets
`X-Forwarded-For` to `{var_add_x_forwarded_for_proxy}`, which writes the chain
without ports.

**Check it.** Send more requests than the per-minute limit allows, each
claiming a different address, five entries deep so that a value up to five too
high still reads one of them:

```bash
for i in $(seq 1 12); do
  f="203.0.113.$i"
  curl -s -o /dev/null -w '%{http_code}\n' -X POST \
    -H 'Content-Type: application/json' -H "X-Forwarded-For: $f, $f, $f, $f, $f" \
    -d '{}' https://<your-host>/api/workflows/check/execute
done
```

The empty body is refused before anything runs, so the check starts no
workflow; it does use ten of your own address's daily allowance. At the default
of 10 a minute the answers are ten `400`s, then `429`. Twelve `400`s mean every
forged address got its own bucket: the value is too high, or a proxy in front
passes the header through. Where Turnstile is on, the answers before the limit
are `403`.

The loop cannot show two things, so check them as well:

- Run it once from outside against `WEB_PORT` itself
  (`http://<your-host>:8080/...`). It must not connect. If it answers, clients
  can go around the ingress. With two proxies in front, run it against the
  second one's own address too: it must not connect, or the proxy must refuse
  it.
- A shared bucket gives the same output. Right after the loop, send one
  request from another network, a phone's hotspot for instance. It must not
  answer `429`; if it does, the two of you share a bucket. The backend log
  since the last start says why: no warning means too low; the warning means
  too high, a request around the ingress, or an entry that is not an address.

## Security headers

nginx answers the SPA with the headers an automated scan (Mozilla Observatory
or similar) grades on; the backend sets its own on `/api`. The policy lives in
[`nginx/security-headers.conf`](nginx/security-headers.conf) and is included in
each SPA location, because an nginx location with any `add_header` of its own
drops every header inherited from the server block.

The Content Security Policy:

```
default-src 'self'; script-src 'self' https://challenges.cloudflare.com;
style-src 'self' 'unsafe-inline'; font-src 'self' data:; img-src 'self' data:;
connect-src 'self'; frame-src https://challenges.cloudflare.com;
frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'
```

Why each allowance is there, and what to change when your deployment differs:

- **No `'unsafe-eval'`.** Nothing in the SDK's runtime dependencies evaluates
  code; schema validation runs an interpreter, not compiled functions.
- **`style-src 'unsafe-inline'`.** The Ace editor and the toast library inject
  `<style>` elements without a nonce. Scripts stay nonce-free and `'self'`-only,
  which is what the scan grades on.
- **`font-src data:`.** The UI package bundles Poppins; the two most-used
  weights are inlined into its stylesheet. No font host is contacted.
- **`img-src data:`.** Vite inlines small images into the bundle, and the
  canvas library draws some of its backgrounds from inline SVG. An image a
  model embeds in Markdown output (`![](https://…)`) is blocked on purpose:
  untrusted output loads nothing from third parties.
- **`https://challenges.cloudflare.com`** in `script-src` and `frame-src` is
  Turnstile, which loads a script and renders an iframe. The origin is allowed
  even when bot protection is off; remove both if you never enable it.
- **`connect-src 'self'`** holds because the SPA reaches `/api` on its own
  origin. If you set `VITE_BACKEND_URL` to another host, add that origin here
  and list the web origin in `ALLOWED_ORIGINS`, or every request is blocked.
- **The public demo** adds `https://api.hsforms.com` to `connect-src` for its
  contact form; the `web` image does not (see [Contact form](#contact-form)).
- **Enterprise smart routing** (libavoid, WebAssembly) needs
  `'wasm-unsafe-eval'` added to `script-src`. The Community SDK runs no
  WebAssembly and no web workers.

`Strict-Transport-Security` is sent on the assumption that TLS terminates at
your ingress in front of `web` (see "TLS / going public"): browsers only honour
it once they reach the origin over HTTPS, and ignore it on plain HTTP. The
remaining headers are `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`
and `Referrer-Policy: strict-origin-when-cross-origin`.

Check a running stack with `curl -sI http://localhost:8080/ | grep -i -E
'content-security|strict-transport|x-frame|x-content|referrer'`, and watch the
browser console for "violates the following Content Security Policy" while
using the editor; a feature that stops working under a tightened policy fails
that way, with a generic network error in the UI.

## Configuration

See [.env.example](.env.example) — every variable is documented there.
Swapping the model is a one-liner: change `AI_MODEL` to any id the endpoint
understands (for OpenRouter, an [OpenRouter model id](https://openrouter.ai/models))
and `docker compose up -d worker`.

**Pointing at a different LLM.** `AI_BASE_URL` takes any OpenAI-compatible
endpoint, so a gateway or a model hosted inside your own network works without
a code change — set it alongside `AI_API_KEY` and `AI_MODEL`. None of the three
has a built-in default; `.env.example` pre-fills the OpenRouter values the stack
used before the endpoint became configurable. Leave any of them empty and the
stack still comes up: every node type runs except AI Agent nodes, which fail
with `ai_not_configured`.

**Before deploying this version behind an ingress.** `TRUST_PROXY` was fixed
in the compose file; it now comes from `.env` and counts proxies (see
["Behind a proxy"](#behind-a-proxy-trust_proxy)). With nothing in front of `web`
there is nothing to do. Behind an ingress, add `TRUST_PROXY=2`, or the value the
table gives for your setup, before you deploy: without it the backend takes the
ingress for the client, and all visitors share one rate-limit bucket.

<a id="before-deploying-this-version"></a>

**Before deploying this version.** The key is now `AI_API_KEY`, and the endpoint
and model are no longer built in, so a `.env` written for an earlier version
needs three lines before this one is deployed:

```bash
AI_API_KEY=<the value that was OPENROUTER_API_KEY>
AI_BASE_URL=https://openrouter.ai/api/v1
AI_MODEL=mistralai/mistral-small-3.2-24b-instruct
```

A `.env` that sets `VITE_BACKEND_URL`, because the frontend is served from
another host than the API, also needs `ALLOWED_ORIGINS=<that web origin>`: the
backend now refuses cross-origin calls it is not told about, where it used to
answer every origin. A `.env` with `VITE_BACKEND_URL` empty needs nothing.

Renaming only the key is not enough: the stack comes up with every AI Agent
node failing `ai_not_configured`, because the endpoint and the model have no
built-in defaults any more. The deploy workflow writes the VM's `.env` from
the repository's `AI_API_KEY` secret and `AI_BASE_URL` / `AI_MODEL` variables,
so for the public demo the change is made in the GitHub settings; with any of
the three empty the deploy still succeeds and AI Agent nodes are off. An
operator deploying by hand can check a stale `.env` for the old name:

```bash
grep -E '^OPENROUTER_API_KEY=.+' .env    # a hit means .env still needs the rename
```

**Pointing at a different Temporal.** Every `TEMPORAL_*` variable reaches the
backend and the worker from one shared block in the compose file, so the two
cannot disagree. `TEMPORAL_ADDRESS`, `TEMPORAL_NAMESPACE`, `TEMPORAL_TLS` and
`TEMPORAL_API_KEY` are all an operated cluster or Temporal Cloud needs. Add
`COMPOSE_FILE=docker-compose.yml` to `.env` at the same time: it leaves the
override file out, so the bundled cluster is not started and cannot block the
apps, and `backend` / `worker` depend only on `app-db`. Run
`docker compose down --remove-orphans` once when switching. A contradictory
`TEMPORAL_*` combination stops both apps at boot with an explanatory error
(`docker compose logs backend worker`). The bundled debug
UI (`--profile debug`) is part of the override and only ever shows the bundled
cluster — an external cluster has its own UI. For a private CA or mTLS, drop the PEM files into [`tls/`](tls/) (git-ignored, mounted
read-only into both containers at `/etc/workflowbuilder/tls`) and set
`TEMPORAL_TLS_CA_PATH` / `_CERT_PATH` / `_KEY_PATH` to those container paths —
see [.env.example](.env.example) for the exact lines. `TEMPORAL_TLS_DIR` may
point at `./tls` or at a directory outside the checkout, nothing else: the
whole repository is the image build context, so a key placed in any other
in-repo directory is copied into the runtime image by a local build.

## Operations

```bash
docker compose logs -f backend worker        # tail the apps
docker compose --profile debug up -d         # Temporal UI on 127.0.0.1:8233
docker compose up -d --build                 # deploy a new version (backend re-applies migrations at boot)
docker compose down                          # stop (volumes survive)
docker exec ai-studio-app-db-1 pg_dump -U wb workflow_builder > backup.sql
```

The public demo is deployed by the `Deploy AI Studio` GitHub Actions workflow:
it builds and pushes both images to the registry, copies the three
`docker-compose*.yml` files from the repo to the VM, writes the VM's
`.env` in full from the repository secrets and variables (with the tags it just
pushed as `RUNTIME_IMAGE` / `WEB_IMAGE`), and runs compose there. Because the
tags live in `.env`, every later compose command on the VM
(`docker compose up -d worker`, `--profile debug`) resolves the deployed
images, not the local `ai-studio-*` build names. It writes `TRUST_PROXY=2` and
`WEB_BIND=127.0.0.1`, unlike the compose defaults: the VM's host nginx appends
to `X-Forwarded-For` and proxies to `localhost:8080`. Repository variables of
the same names override both. The VM's compose files and
`.env` are both that copy — change them in the repo or the GitHub settings,
never on the VM: the next deploy overwrites a hand edit.

**Shared Postgres (public demo only).** The demo VM runs one Postgres on the host for all of
its stacks. [`docker-compose.shared-postgres.yml`](docker-compose.shared-postgres.yml) drops
`app-db` and `temporal-db` and points the apps and Temporal at that server. It applies only
when `COMPOSE_FILE` names it; the workflow writes `COMPOSE_FILE` into the VM's `.env` from the
`AI_STUDIO_COMPOSE_FILE` Actions variable, and an unset variable means the bundled databases.
Backups then run on the host (`pg_dump ai_studio`), not through `docker exec`.

<a id="contact-form"></a>

**Contact form (public demo only).** The workflow builds the web image from the
`web-demo` target: `web` plus an exit-intent HubSpot contact form. It downloads
`contact-form.js` from a `synergycodes/hubspot-contact-form` release, named by tag
and checked against a SHA-256 (a release asset can be replaced under the same tag,
so the sum is what fixes the file), and
writes the `<script>` tag into `deploy/ai-studio/contact-form/` (git-ignored); the
target copies the script next to the SPA, puts the tag into `index.html` and adds
`https://api.hsforms.com` to `connect-src`. The ids come from the
`HUBSPOT_PORTAL_ID` / `HUBSPOT_FORM_ID` Actions variables, the version, the sum and
the copy from the workflow's `env`. The repo is private, so the download needs the
`CONTACT_FORM_TOKEN` secret (read access to it). To move to a newer widget, change
`CONTACT_FORM_VERSION` and `CONTACT_FORM_SHA256` together; the comment above them
has the command for the sum. Compose, `pack-offline.sh` and the mirror build
all name the `web` target, so no other deployment carries the form or the extra
origin.

Workflow data is treated as ephemeral for the public demo — losing the
volumes is acceptable; there is nothing precious in them.

**Before deploying a worker image that changes which execution events are
emitted**, let in-flight executions finish. Temporal replays a running
workflow's history against the deployed code, so a run started on the old
emit sequence diverges when replayed on the new one. Check for active runs in
the Temporal UI (`--profile debug` for the bundled cluster, your cluster's own UI
otherwise), or accept that any still running will fail. Deploys that leave the emit sequence alone are unaffected. See
[`replay-audit.md`](../../packages/execution-core/replay-audit.md) rule 9.
A change the worker gates behind `patched()` needs no wait: runs started on the old
image finish the old way. Such a deploy rolls forward only. Once a run has started on
the new image, deploying the previous one stalls it, so fix forward instead. The
`@workflowbuilder/temporal` 0.5.0 event scheduler is such a change; see
[Versioning and replay](../../packages/temporal/README.md#versioning-and-replay).

**A release that widens what the worker accepts from the backend** (a new key on a
decision, as `outcome` was) wants the reverse: workers before the backend. This stack
cannot express it, since the backend is the migrator and the worker waits for it to be
healthy, so `docker compose up -d --build` recreates the backend first. Until the worker
is recreated, seconds later, a rejection answers 500. Accepted for the reference
deployment; the worker README ("Temporal specifics") has the reasoning. The deadline of
`@workflowbuilder/temporal` 0.5.0 has the same window: a run started with a deadline
before the worker is recreated runs on the old worker's code, so its deadline never
fires and the step waits for a decision.

## Known limitations (accepted for the lean MVP)

- **No login.** The API is open (`WB_AUTH_PORT=allow-all`); anyone with the
  URL can create and run workflows within the rate limits. The SDK has an
  `AuthPort` seam for wiring real auth later. A workflow or a run is reachable
  by whoever holds its id, which is random and never listed (`ENABLE_WB_LISTING`
  stays unset, so the collection routes answer 403). A run's link therefore
  grants full control of that run: reading it, stopping it, deciding for it.
- **Single backend replica.** The rate limiter is process-local. Scaling out
  needs a shared store (Redis) — deferred to the scale-ready task.
- **The rate limit is per address.** An IPv6 client can move within its own
  /64 and get a fresh bucket each time. With the default `WEB_BIND` the stack
  listens on IPv4 only, so this matters behind an ingress that accepts IPv6.
  The provider's spend limit stays the hard ceiling.
- **`temporalio/auto-setup` is dev-grade.** Fine for a demo; move to Temporal
  Cloud or an operated cluster for sustained load. That move is configuration
  only — see "Pointing at a different Temporal" above.
- **Anyone-can-edit demo content.** Visitors share one workspace; data is
  wiped whenever you decide to recreate the volumes.
- **Drafts are stored unvalidated.** `POST /api/workflows` and
  `PATCH /api/workflows/:id/draft` keep any JSON, so anyone can save a draft
  the editor cannot draw. Opening it from a `?workflowId=` link ends on an
  error screen with a way back to the local draft; a subtler value that draws
  wrongly shows wrongly. Either has to be removed by hand: from `workflows`,
  or for a run from `executions`.
