// Fail closed if a whole surface disappears, or if a required test is skipped.
export default class RequiredChecks {
  onBegin(config, suite) { this.tests = suite.allTests(); }
  onEnd() {
    const required = new Set([320, 1280].flatMap(width => [
      `offline navigation ${width}`, `offline keyboard family ${width}`, `offline host isolation ${width}`,
      `site navigation ${width}`, `site keyboard family ${width}`, `deep link, exact brief and portable files ${width}`,
      `order decisions ${width}`,
    ]));
    for (const title of ['playbooks and shared steps without JavaScript','brief handoff in both modes',
      'present an order review','homepage references and preview','project assets, search and offline download']) {
      required.add(title);
    }
    for (const test of this.tests) {
      if (test.outcome() === 'expected' && test.expectedStatus === 'passed') required.delete(test.title);
    }
    if (required.size) {
      console.error(`Missing or unsuccessful checks: ${[...required].join(', ')}`);
      return {status:'failed'};
    }
  }
}
