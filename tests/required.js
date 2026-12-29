import { relative } from 'node:path';

const widths = [320, 1280];
export const required = {
  'offline.spec.js': widths.flatMap(width => [
    `offline navigation ${width}`, `offline keyboard family ${width}`, `offline host isolation ${width}`,
  ]),
  'site.spec.js': [
    ...widths.flatMap(width => [
      `site navigation ${width}`, `site keyboard family ${width}`, `deep link, exact brief and portable files ${width}`,
      `first review and editor setup ${width}`,
      `order decisions ${width}`,
    ]),
    'sheep motion is optional', 'scroll from the fence to the proposed write', 'sheep follow reading progress across the docs',
    'section links clear the reading bar once', 'history replay and reduced motion',
    'playbooks and shared steps without JavaScript', 'brief handoff in both modes',
    'present an order review', 'homepage references and preview', 'project assets, search and offline download',
  ],
};

export default class RequiredChecks {
  onBegin(config, suite) { this.tests = suite.allTests(); }
  onEnd() {
    const passed = new Map();
    for (const [file, titles] of Object.entries(required)) {
      for (const title of titles) passed.set(`${file}: ${title}`, null);
    }
    for (const test of this.tests) {
      const id = `${relative(import.meta.dirname, test.location.file)}: ${test.title}`;
      if (!passed.has(id)) continue;
      // A namesake in another spec cannot stand in. Multiple matches here are ambiguous.
      passed.set(id, passed.get(id) === null && test.expectedStatus === 'passed' && test.outcome() === 'expected');
    }
    const missing = [...passed.keys()].filter(id => !passed.get(id));
    if (missing.length) {
      console.error(`Missing or unsuccessful checks: ${missing.join(', ')}`);
      return {status:'failed'};
    }
  }
}
