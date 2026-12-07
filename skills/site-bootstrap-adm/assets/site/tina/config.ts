import { defineConfig } from 'tinacms';

// Tina Cloud project settings: TINA_CLIENT_ID is public, TINA_TOKEN is a secret.
// Both are build variables; the image has no /admin editor unless both are set.
export default defineConfig({
  branch: process.env.GITHUB_BRANCH || process.env.COOLIFY_BRANCH || 'main',
  clientId: process.env.TINA_CLIENT_ID,
  token: process.env.TINA_TOKEN,
  build: { outputFolder: 'admin', publicFolder: 'public' },
  media: { tina: { mediaRoot: 'images', publicFolder: 'public' } },
  schema: {
    collections: [
      {
        name: 'home',
        label: 'Home page',
        path: 'content',
        format: 'json',
        match: { include: 'home' },
        ui: { allowedActions: { create: false, delete: false } },
        fields: [
          { type: 'string', name: 'title', label: 'Heading', required: true },
          { type: 'string', name: 'text', label: 'Text', ui: { component: 'textarea' } },
        ],
      },
    ],
  },
});
