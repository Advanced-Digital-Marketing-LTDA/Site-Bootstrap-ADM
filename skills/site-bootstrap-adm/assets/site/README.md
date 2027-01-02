# Astro website

Use Node 24.19 and npm 11.9. Install with `npm ci`, then run `npm run dev`.
Edit pages in `src/pages` and put public files in `public`. The home page text lives in
`content/home.json`.

```sh
cp .env.example .env
npm run check
npm run build
npm start
```

Set SITE_URL to the site's canonical origin before building. Content pages
prerender; the Astro standalone Node server also handles /healthz. /build.json
contains SOURCE_COMMIT from the build, or local for a development build.
The standalone server reads exported runtime variables, not .env. For a custom
local listener, run `HOST=127.0.0.1 PORT=4322 npm start`.

Build the production image with public settings:

```sh
docker build --build-arg SITE_URL=https://example.com \
  --build-arg SOURCE_COMMIT="$(git rev-parse HEAD)" -t astro-site .
docker run --rm -p 127.0.0.1:4321:4321 astro-site
```

In Coolify select Dockerfile, root context, /Dockerfile and exposed port 4321.
Set SITE_URL as a build variable and enable source-commit availability during
build. Map the HTTPS domain to destination port 4321; Coolify handles public TLS.
Keep HOST=0.0.0.0 and PORT=4321 in the container. No persistent volume is needed.

Check the home page, a missing page, /healthz and /build.json after deployment.
Retain the previous working image for rollback. Remove the template's noindex
meta tags and change public/robots.txt when the actual site is ready for indexing.

## Tests

```sh
npm run lint
npm test
npx playwright install chromium
PUBLIC_RECAPTCHA_SITE_KEY=test-site-key npm run build
npm run test:browser
npm run test:mutation
```

`npm test` sends generated messages to the contact endpoint, with a local email server and a local stand-in for
Google. The browser tests use the built site on desktop and phone screens. Each test checks a rule over many
generated inputs; add rules for new features in `tests`, and leave page text out of them. `npm run test:mutation`
plants faults in the TypeScript files of `src` and counts how many the tests catch: at least 80% is the goal.

## Editor (Tina Cloud)

`tina/config.ts` defines the editor schema; the production build reads `content/*.json`
directly. Create a Tina Cloud project for the repository at app.tina.io and add the site's
address to its allowed sites. Set `TINA_CLIENT_ID`, `TINA_TOKEN` and `GITHUB_BRANCH` as Docker
build variables; the image then includes `/admin`, and every save is committed to the branch.
Setting only one of the two keys stops the build, and setting neither builds the site without
`/admin`. `TINA_TOKEN` is a build argument, so keep the image on your own server. After changing
the schema run `npx tinacms build --local --skip-cloud-checks` and commit `tina/tina-lock.json`.
`npm run dev:cms` edits local content.

## Contact form (reCAPTCHA v3 and SMTP)

`/contact/` posts JSON to `/api/contact`, which checks the reCAPTCHA v3 token (action `contact`,
score 0.5 or higher) and emails the message through SMTP. Create a v3 key pair at
google.com/recaptcha/admin for the site's domain. Set `PUBLIC_RECAPTCHA_SITE_KEY` as a build
variable; without it the page says the form is off. Set `RECAPTCHA_SECRET`, `SMTP_HOST`,
`SMTP_PORT`, `SMTP_USER`, `SMTP_TOKEN` and `LEAD_TO` as runtime variables only, never as build
variables. The endpoint answers 403 for a rejected token, 503 when reCAPTCHA or SMTP is not
configured or reCAPTCHA cannot be reached, and 502 when sending fails.
