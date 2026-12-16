// Fail closed if a whole surface disappears, or if a required test is skipped.
export default class RequiredChecks {
  onBegin(config, suite) { this.tests = suite.allTests(); }
  onEnd() {
    const required = new Set(['offline navigation 320','offline navigation 1280',
      'offline host isolation 320','offline host isolation 1280',
      'site navigation 320','site navigation 1280','deep link, exact brief and portable files',
      'order decisions 320','order decisions 1280','playbooks and shared steps without JavaScript',
      'brief handoff in both modes','present an order review','homepage references and preview',
      'project assets, search and offline download']);
    for (const test of this.tests) {
      if (test.outcome() === 'expected' && test.expectedStatus === 'passed') required.delete(test.title);
    }
    if (required.size) {
      console.error(`Missing or unsuccessful checks: ${[...required].join(', ')}`);
      return {status:'failed'};
    }
  }
}
