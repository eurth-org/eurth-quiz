// @ts-check
import svelte from '@astrojs/svelte';
import eurth from '@eurth/style/astro';
import { defineConfig } from 'astro/config';
import { site } from './eurth.config.mjs';

// Not kept for offline: the pages for refused visitors, and a file only Wrangler reads.
export default defineConfig({
  integrations: [svelte(), eurth(site, { offlineSkip: [/^\.assetsignore$/, /^staff\/(refused|sign-in-failed)\//] })],
});
