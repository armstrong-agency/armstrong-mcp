import type {
  RuleDefinition,
  PageContext,
  EvaluationResult,
  RuleResult,
} from './types.js';

/**
 * Evaluate a set of rules against a page context.
 * Pure function — no side effects.
 */
export function evaluate(
  rules: RuleDefinition[],
  context: PageContext,
): EvaluationResult {
  const start = Date.now();
  const results: RuleResult[] = [];

  for (const rule of rules) {
    const violations = rule.check(context);
    results.push({
      rule: {
        id: rule.id,
        name: rule.name,
        category: rule.category,
        severity: rule.severity,
      },
      passed: violations.length === 0,
      violations,
    });
  }

  let errors = 0, warnings = 0, info = 0, passed = 0;
  for (const r of results) {
    if (r.passed) { passed++; continue; }
    if (r.rule.severity === 'error') errors++;
    else if (r.rule.severity === 'warning') warnings++;
    else info++;
  }

  // Score: 100 * (passed / total), weighted by severity
  const total = results.length;
  const weightedPenalty = errors * 10 + warnings * 3 + info * 1;
  const maxPenalty = total * 10;
  const score = maxPenalty > 0 ? Math.max(0, Math.round(100 * (1 - weightedPenalty / maxPenalty))) : 100;

  return {
    url: context.url,
    timestamp: new Date().toISOString(),
    duration: Date.now() - start,
    score,
    results,
    summary: { errors, warnings, info, passed, total },
  };
}

/**
 * Filter rules by category, tags, or severity.
 */
export function filterRules(
  rules: RuleDefinition[],
  filter: {
    categories?: string[];
    tags?: string[];
    severities?: string[];
  },
): RuleDefinition[] {
  return rules.filter((rule) => {
    if (filter.categories && !filter.categories.includes(rule.category)) return false;
    if (filter.tags && !filter.tags.some((t) => rule.tags.includes(t))) return false;
    if (filter.severities && !filter.severities.includes(rule.severity)) return false;
    return true;
  });
}
