import { defineConfig } from 'astro/config';
import starlight from '@astrojs/starlight';
import preact from '@astrojs/preact';
import { copyFileSync } from 'node:fs';

export default defineConfig({
  output: 'static',
  integrations: [
    preact(),
    starlight({
      title: 'No-Sheep',
      customCss: ['./src/style.css'],
      sidebar: [
        {label:'Get started', items: ['index', 'brief', 'pdd', 'review']},
        {label:'Reference', items: ['rules', 'explorer', 'guide']},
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
