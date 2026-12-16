// Inlined into the standalone HTML as well as bundled in the Astro controls.
export function matchingRules(rules, query, family) {
  const term = query.trim().toLowerCase();
  return rules.filter(rule => (!family || rule.family === family) &&
    [rule.id, rule.title, rule.family, rule.symptom, rule.exception, ...rule.patternIds]
      .some(value => value.toLowerCase().includes(term)));
}
