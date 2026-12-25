// @ts-check
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, fontProviders } from 'astro/config';
import cloudflare from '@astrojs/cloudflare';
import svelte from '@astrojs/svelte';
import tailwindcss from '@tailwindcss/vite';
import seoFiles from './integrations/seo-files.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);

/**
 * The unicode-range a @fontsource package declares for its latin files.
 * @param {string} pkg
 * @returns {[string, ...string[]]}
 */
const latinRange = (pkg) => require(`${pkg}/unicode.json`).latin.split(',');

// SITE = domínio canônico (canonical, OG, sitemap.xml, robots.txt).
// Configurável via .env ou variável de ambiente no build.
const SITE = process.env.SITE ?? 'https://supletivo.net.br';

export default defineConfig({
  site: SITE,
  output: 'static',
  adapter: cloudflare(),
  trailingSlash: 'ignore',
  build: {
    // CSS pequeno → inline no HTML, elimina request render-blocking
    inlineStylesheets: 'always',
  },
  // Font files come from the installed @fontsource packages, so the build needs no network (#66).
  fonts: [
    {
      provider: fontProviders.local(),
      name: 'Inter',
      cssVariable: '--font-inter',
      fallbacks: ['sans-serif'],
      unicodeRange: latinRange('@fontsource/inter'),
      options: {
        variants: [
          {
            weight: 400,
            style: 'normal',
            src: ['@fontsource/inter/files/inter-latin-400-normal.woff2'],
          },
          {
            weight: 700,
            style: 'normal',
            src: ['@fontsource/inter/files/inter-latin-700-normal.woff2'],
          },
        ],
      },
    },
    {
      provider: fontProviders.local(),
      name: 'Archivo Black',
      cssVariable: '--font-archivo-black',
      fallbacks: ['sans-serif'],
      unicodeRange: latinRange('@fontsource/archivo-black'),
      options: {
        variants: [
          {
            weight: 400,
            style: 'normal',
            src: ['@fontsource/archivo-black/files/archivo-black-latin-400-normal.woff2'],
          },
        ],
      },
    },
  ],
  integrations: [svelte(), seoFiles()],
  vite: {
    plugins: [tailwindcss()],
    resolve: {
      alias: {
        '~': path.resolve(__dirname, './src'),
      },
    },
  },
});
