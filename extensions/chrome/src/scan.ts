import { builtinRules, buildPageContext, evaluate } from '@armstrong/rules';
import type { EvaluationResult } from '@armstrong/rules';

/** Run the shared rules on a page's HTML. Pure, so it is tested without Chrome. */
export function scanHtml(url: string, html: string): EvaluationResult {
  return evaluate(builtinRules, buildPageContext(url, html));
}

const severityOrder = { error: 0, warning: 1, info: 2 } as const;

/** Failed rules, worst first. */
export function failedRules(result: EvaluationResult) {
  return result.results
    .filter((r) => !r.passed)
    .sort((a, b) => severityOrder[a.rule.severity] - severityOrder[b.rule.severity]);
}

/** Plain-text report for the Copy button. */
export function textReport(result: EvaluationResult): string {
  return [
    `Site Scanner report for ${result.url}`,
    `Score ${result.score} (${result.summary.passed}/${result.summary.total} checks passed)`,
    ...failedRules(result).flatMap((r) => [
      `[${r.rule.severity}] ${r.rule.name}`,
      ...r.violations.map((v) => `  - ${v.message}${v.suggestion ? ` Fix: ${v.suggestion}` : ''}`),
    ]),
  ].join('\n');
}
