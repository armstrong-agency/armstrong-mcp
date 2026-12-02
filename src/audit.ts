import { loadPage } from './page';
import { buildPageContext, builtinRules, evaluate } from '../packages/rules/src/index';
import type { EvaluationResult } from '../packages/rules/src/index';
import type { Env } from './types';

const CATEGORIES = ['seo', 'accessibility', 'performance', 'best-practices'] as const;

/** Shape audit_page returns: score plus failed findings, grouped by category. */
export function formatAudit(result: EvaluationResult) {
	const failed = result.results.filter((r) => !r.passed);
	const findings = failed.flatMap((r) =>
		r.violations.map((v) => ({
			ruleId: r.rule.id,
			rule: r.rule.name,
			category: r.rule.category,
			severity: v.severity,
			message: v.message,
			...(v.target ? { target: v.target } : {}),
			...(v.suggestion ? { fix: v.suggestion } : {}),
		})),
	);
	const byCategory = Object.fromEntries(
		CATEGORIES.map((c) => {
			const inCat = result.results.filter((r) => r.rule.category === c);
			return [c, { checked: inCat.length, failed: inCat.filter((r) => !r.passed).length }];
		}),
	);
	return {
		url: result.url,
		score: result.score,
		summary: { ...result.summary, byCategory },
		findings,
		passed: result.results.filter((r) => r.passed).map((r) => r.rule.id),
	};
}

/** Pure part of the audit: HTML in, findings out. */
export function auditHtml(url: string, html: string) {
	return formatAudit(evaluate(builtinRules, buildPageContext(url, html)));
}

export async function auditPage(url: string, env: Env) {
	const page = await loadPage(url, env);
	return auditHtml(page.finalUrl, page.html);
}
