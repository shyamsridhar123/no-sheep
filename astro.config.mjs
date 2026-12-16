import { defineConfig } from 'astro/config';
import starlight from '@astrojs/starlight';
import preact from '@astrojs/preact';
import { copyFileSync } from 'node:fs';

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
        {tag: 'meta', attrs: {property: 'og:image', content: (pages?.origin ?? '') + base + 'order-preview.png'}},
        {tag: 'meta', attrs: {property: 'og:image:alt', content: 'A display-only change keeps the formatter and removes an unexpected order history write.'}},
      ],
      components: { Header: './src/components/Header.astro', SkipLink: './src/components/SkipLink.astro' },
      customCss: ['./src/style.css'],
      sidebar: [
        {label:'Get started', items: ['index', 'brief', 'present']},
        {label:'Playbooks', items: ['implement', 'review', 'pilot']},
        {label:'Reference', items: ['pdd', 'rules', 'explorer', 'guide']},
      ],
    }),
    {
      name: 'portable-files',
      hooks: {
        'astro:build:done': ({dir}) => {
          for (const name of ['no-sheep-agent.md', 'anti-slop-field-guide.md', 'anti-slop-explorer.html', 'anti-slop-catalog.json',
            'antithesis-review.md', 'antithesis-inventory.json', 'pdd-kit-review.md']) {
            copyFileSync(name, new URL(name,dir));
          }
        },
      },
    },
  ],
});
