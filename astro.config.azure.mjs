// @ts-check
import { defineConfig, envField } from 'astro/config';

import tailwindcss from '@tailwindcss/vite';
import sitemap from '@astrojs/sitemap';
import node from '@astrojs/node';

export default defineConfig({
  site: process.env.SITE_URL || 'https://happy-pebble-03648d80f.5.azurestaticapps.net',

  adapter: node({ mode: 'standalone' }),

  outDir: 'dist/azure',

  env: {
    schema: {
      SITE_INDEXABLE: envField.boolean({ context: 'server', access: 'public', default: false }),
      MICROSOFT_TENANT_ID: envField.string({ context: 'server', access: 'secret', optional: true }),
      MICROSOFT_CLIENT_ID: envField.string({ context: 'server', access: 'secret', optional: true }),
      MICROSOFT_CLIENT_SECRET: envField.string({ context: 'server', access: 'secret', optional: true }),
      CONTACT_MAIL_FROM: envField.string({ context: 'server', access: 'secret', optional: true }),
      CONTACT_MAIL_TO: envField.string({ context: 'server', access: 'secret', optional: true }),
      CONTACT_ALLOWED_ORIGINS: envField.string({ context: 'server', access: 'secret', optional: true }),
      // Chave da API da Anthropic para o assistente do site (/api/chat). Sem ela, o chat mostra só WhatsApp e formulário.
      ANTHROPIC_API_KEY: envField.string({ context: 'server', access: 'secret', optional: true }),
      CLARITY_PROJECT_ID: envField.string({ context: 'client', access: 'public', optional: true, default: 'znayhno0yi' }),
    },
  },

  vite: {
    plugins: [tailwindcss()]
  },

  integrations: [sitemap()]
});
