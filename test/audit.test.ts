import { describe, it, expect } from 'vitest';
import { auditHtml } from '../src/audit';

const BAD = `<html><head><script src="/a.js"></script><script src="http://insecure.example/b.js" defer></script></head><body>
<img src="x.png"><a href="/x"></a><h3>Skip</h3><img src="http://insecure.example/y.png" alt="y">
</body></html>`;

const GOOD = `<html lang="en"><head>
<title>A good fifty character title for an audit test</title>
<meta name="description" content="A page that passes the SEO checks in the shared rules package for testing.">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta property="og:title" content="Good"><meta property="og:description" content="Good">
<meta property="og:image" content="https://example.com/og.png">
</head><body><h1>Heading</h1><h2>Sub</h2><img src="a.png" alt="A"><a href="/about">About us</a></body></html>`;

describe('audit_page (shared @armstrong/rules)', () => {
	it('checks every category from the shared rules package', () => {
		const r = auditHtml('https://example.com/', GOOD);
		for (const c of ['seo', 'accessibility', 'performance', 'best-practices']) {
			expect(r.summary.byCategory[c].checked).toBeGreaterThan(0);
		}
		expect(r.summary.total).toBe(14);
	});

	it('reports findings with category, severity and rule id', () => {
		const r = auditHtml('https://example.com/', BAD);
		const ids = new Set(r.findings.map((f) => f.ruleId));
		expect(ids.has('seo-meta-title')).toBe(true);
		expect(ids.has('seo-single-h1')).toBe(true);
		expect(ids.has('a11y-img-alt')).toBe(true);
		expect(ids.has('bp-https-resources')).toBe(true);
		expect(ids.has('perf-render-blocking-scripts')).toBe(true);
		for (const f of r.findings) {
			expect(['seo', 'accessibility', 'performance', 'best-practices']).toContain(f.category);
			expect(f.message).toBeTruthy();
		}
		expect(r.score).toBeLessThan(auditHtml('https://example.com/', GOOD).score);
	});

	it('scores a clean page high with few findings', () => {
		const r = auditHtml('https://example.com/', GOOD);
		expect(r.score).toBeGreaterThanOrEqual(90);
		expect(r.passed).toContain('seo-meta-title');
	});
});
