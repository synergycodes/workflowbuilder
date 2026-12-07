# Targets: runtime (backend + worker, command chosen per compose service),
# web (nginx, SPA + /api proxy). Build context must be the repo root —
# workspace packages are linked via pnpm `workspace:*`.
#
# No `# syntax=` line on purpose: it would pull the build frontend from Docker Hub
# as an unpinned fourth download. Needs Docker Engine 23+ (built-in BuildKit frontend).
#
# Exact Node pin: engineStrict rejects any other version. pnpm via npm, not
# corepack — this Node's corepack cannot load pnpm 10
# (ERR_VM_DYNAMIC_IMPORT_CALLBACK_MISSING). Keep in sync with `packageManager`.
#
# This step and `pnpm fetch` are the two that need the registry. Both mount an optional
# `npmrc` secret, so a build can use a registry mirror without baking its token into a
# layer (README "Air-gapped / offline install").
FROM node:22.12.0-bookworm-slim AS base
ENV PNPM_HOME=/pnpm \
    PATH="/pnpm:$PATH" \
    # husky needs the .git dir that the build context excludes
    HUSKY=0 \
    npm_config_store_dir=/pnpm/store \
    CI=true
RUN --mount=type=cache,id=npm-cache,target=/root/.npm \
    --mount=type=secret,id=npmrc,target=/root/.npmrc \
    npm install -g pnpm@10.17.0 --prefer-offline
WORKDIR /app

# `useNodeVersion` would make pnpm download Node from nodejs.org for lifecycle scripts:
# fatal with no network, redundant on this base image (engineStrict still pins it).
# Stripped in the image only, twice because `COPY . .` restores the file.
FROM base AS source
COPY pnpm-lock.yaml pnpm-workspace.yaml ./
RUN --network=none sed -i '/^useNodeVersion:/d' pnpm-workspace.yaml
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store \
    --mount=type=secret,id=npmrc,target=/root/.npmrc \
    pnpm fetch
COPY . .
RUN --network=none sed -i '/^useNodeVersion:/d' pnpm-workspace.yaml

# @workflowbuilder/temporal is the one workspace dependency of backend/worker that
# ships built output: its `exports` point at ./dist, and .dockerignore keeps dist out
# of the build context. It cannot build itself during the runtime install either,
# because tsup is a devDependency and that install is --prod. So it is built here,
# with dev dependencies present, and only the result is carried over.
FROM source AS package-build
RUN --network=none --mount=type=cache,id=pnpm-store,target=/pnpm/store \
    pnpm install --frozen-lockfile --offline --filter @workflowbuilder/temporal...
RUN --network=none pnpm build:temporal

# tsx runs TS directly — required anyway for the worker, whose workflow
# sandbox bundles from TS source on disk at runtime.
#
# Every RUN after `pnpm fetch` is --network=none: `--offline` stops only pnpm's
# resolver, not lifecycle scripts or builds. tools/check-offline-build.mjs
# enforces it from `pnpm check`.
#
# Inherits the whole-lockfile virtual store that `pnpm fetch` materialised (~1.5 GB,
# docs and release toolchains included). A clean stage fed by `pnpm deploy --prod`
# would ship only backend + worker (follow-up: slim-runtime-image).
FROM source AS runtime
COPY --from=package-build /app/packages/temporal/dist ./packages/temporal/dist
RUN --network=none --mount=type=cache,id=pnpm-store,target=/pnpm/store \
    # `prepare` runs husky at the root, and `tsup` in packages/temporal — neither is
    # available in a --prod install, and the dist copied above is what it would produce
    npm pkg delete scripts.prepare && \
    (cd packages/temporal && npm pkg delete scripts.prepare) && \
    pnpm install --frozen-lockfile --offline --prod \
    --filter backend... --filter execution-worker...

# VITE_BACKEND_URL is baked at build time; empty = same-origin /api,
# proxied by the web target's nginx. The install builds the dist of every
# workspace package the app imports (tokens, UI, SDK) through their `prepare`.
FROM source AS frontend-build
ARG VITE_BACKEND_URL=
RUN --network=none --mount=type=cache,id=pnpm-store,target=/pnpm/store \
    pnpm install --frozen-lockfile --offline --filter @workflow-builder/ai-studio...
RUN --network=none VITE_BACKEND_URL=$VITE_BACKEND_URL pnpm build:ai-studio

FROM nginx:1.31-alpine AS web
COPY deploy/ai-studio/nginx/default.conf /etc/nginx/conf.d/default.conf
COPY deploy/ai-studio/nginx/security-headers.conf /etc/nginx/snippets/security-headers.conf
COPY --from=frontend-build /app/dist/apps/ai-studio /usr/share/nginx/html

# Public demo only: `web` plus the HubSpot contact form. deploy-ai-studio.yml writes both
# copied files first; every other build names `--target web` (README "Contact form").
FROM web AS web-demo
COPY deploy/ai-studio/contact-form/contact-form.js /usr/share/nginx/html/contact-form.js
COPY deploy/ai-studio/contact-form/script-tag.html /tmp/contact-form-script-tag.html
RUN --network=none cd /usr/share/nginx/html && \
    test -s /tmp/contact-form-script-tag.html && \
    grep -q '</head>' index.html && \
    awk 'NR == FNR { tag = tag $0; next } \
         { at = index($0, "</head>"); if (at) $0 = substr($0, 1, at - 1) tag substr($0, at) } 1' \
      /tmp/contact-form-script-tag.html index.html > /tmp/index.html && \
    cat /tmp/index.html > index.html && \
    rm /tmp/index.html && \
    sed -i "s|connect-src 'self'|& https://api.hsforms.com|" /etc/nginx/snippets/security-headers.conf && \
    grep -q "connect-src 'self' https://api.hsforms.com" /etc/nginx/snippets/security-headers.conf
