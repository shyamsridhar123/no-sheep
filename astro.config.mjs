import { defineConfig } from 'astro/config';
import starlight from '@astrojs/starlight';
import preact from '@astrojs/preact';
import { copyFileSync } from 'node:fs';
import { portable } from './scripts/portable-files.mjs';

// configure-pages returns the full project URL, not necessarily with a trailing slash.
const pages = process.env.NO_SHEEP_PAGES_URL ? new URL(process.env.NO_SHEEP_PAGES_URL) : undefined;
const base = pages ? pages.pathname.replace(/\/?$/, '/') : '/';

export default defineConfig({
  site: pages?.origin,
  base,
  output: 'static',
  outDir: pages ? './dist-pages' : './dist',
  integrations: [
    preact(),
    starlight({
      title: 'No-Sheep',
      favicon: '/sheep.svg',
      head: [
        // Generated routes are not public files: Vite won't prefix their CSS URLs.
        {tag: 'style', content: `:root{--hills:url("${base}pasture-night.png");--jump:url("${base}sheep-jump.png")}
          :root[data-theme="light"]{--hills:url("${base}pasture-day.png")}`},
        {tag: 'meta', attrs: {property: 'og:image', content: (pages?.origin ?? '') + base + 'order-preview.png'}},
        {tag: 'meta', attrs: {property: 'og:image:alt', content: 'Display-only order diff: keep formatMoney on line 20 and remove the saveRecentOrder history write on line 21.'}},
      ],
      components: {
        Header: './src/components/Header.astro',
        Hero: './src/components/Hero.astro',
        PageTitle: './src/components/PageTitle.astro',
        SkipLink: './src/components/SkipLink.astro',
      },
      customCss: ['./src/style.css'],
      sidebar: [
        {label:'Get started', items: ['index', 'start', 'brief', 'editor', 'present']},
        {label:'Playbooks', items: ['implement', 'review', 'pilot']},
        {label:'Reference', items: ['pdd', 'rules', 'explorer', 'guide']},
      ],
    }),
    {
      name: 'portable-files',
      hooks: {
        'astro:build:done': ({dir}) => {
          for (const name of portable) {
            copyFileSync(name, new URL(name,dir));
          }
        },
      },
    },
  ],
});
