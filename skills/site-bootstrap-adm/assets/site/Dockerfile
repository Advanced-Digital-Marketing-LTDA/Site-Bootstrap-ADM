# syntax=docker/dockerfile:1
FROM node:24.19.0-slim AS build
WORKDIR /app
ENV ASTRO_TELEMETRY_DISABLED=1
COPY package.json package-lock.json ./
RUN --mount=type=secret,id=build_ca \
    if [ -f /run/secrets/build_ca ]; then export NODE_EXTRA_CA_CERTS=/run/secrets/build_ca; fi; \
    npm install --global npm@11.9.0 --ignore-scripts && npm ci --ignore-scripts
COPY astro.config.mjs tsconfig.json ./
COPY content ./content
COPY tina ./tina
COPY src ./src
COPY public ./public
ARG SITE_URL=http://localhost:4321
ARG SOURCE_COMMIT=local
ARG PUBLIC_RECAPTCHA_SITE_KEY=
# The /admin editor is built only when the Tina Cloud keys are set; setting just one of them stops the build.
ARG TINA_CLIENT_ID=
ARG TINA_TOKEN=
ARG GITHUB_BRANCH=main
RUN if [ -n "$TINA_CLIENT_ID" ] || [ -n "$TINA_TOKEN" ]; then \
      if [ -z "$TINA_CLIENT_ID" ] || [ -z "$TINA_TOKEN" ]; then echo "Set both TINA_CLIENT_ID and TINA_TOKEN, or neither" >&2; exit 1; fi; \
      npx tinacms build --skip-cloud-checks; \
    fi \
    && npm run build && npm prune --omit=dev --ignore-scripts

FROM node:24.19.0-slim
WORKDIR /app
ENV NODE_ENV=production HOST=0.0.0.0 PORT=4321
COPY --from=build --chown=node:node /app/dist ./dist
COPY --from=build --chown=node:node /app/node_modules ./node_modules
COPY --from=build /app/package.json ./package.json
COPY LICENSE ./LICENSE
USER node
EXPOSE 4321
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+process.env.PORT+'/healthz').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "./dist/server/entry.mjs"]
