import { describe, it, expect } from 'vitest';
import { analyzeSchema, extractJsonLd, validateBlock, readSignals } from '../src/schema';

const ld = (o: unknown) => `<script type="application/ld+json">${JSON.stringify(o)}</script>`;

describe('extractJsonLd', () => {
	it('finds blocks with any quoting and strips CDATA', () => {
		const html = `<script type='application/ld+json'>{"a":1}</script><script type=application/ld+json><![CDATA[{"b":2}]]></script><script>{"no":1}</script>`;
		expect(extractJsonLd(html)).toEqual(['{"a":1}', '{"b":2}']);
	});
});

describe('validateBlock', () => {
	it('reports invalid JSON', () => {
		const b = validateBlock('{bad');
		expect(b.valid).toBe(false);
		expect(b.type).toBe('Invalid');
	});
	it('flags missing @context and required props, warns on recommended', () => {
		const b = validateBlock(JSON.stringify({ '@type': 'Organization' }));
		expect(b.valid).toBe(false); // missing @context is an error
		const msgs = b.details.map((d) => d.message).join('\n');
		expect(msgs).toContain('Missing @context');
		expect(msgs).toContain('Organization should have "name"');
		expect(msgs).toContain('should have "logo"');
	});
	it('passes a complete Organization', () => {
		const b = validateBlock(JSON.stringify({ '@context': 'https://schema.org', '@type': 'Organization', name: 'A', url: 'https://a.com', logo: 'https://a.com/l.png', sameAs: ['https://x.com/a'] }));
		expect(b.valid).toBe(true);
		expect(b.details).toHaveLength(0);
	});
	it('validates nested nodes inside @graph and FAQ questions', () => {
		const b = validateBlock(JSON.stringify({
			'@context': 'https://schema.org',
			'@graph': [
				{ '@type': 'WebSite', name: 'A', url: 'https://a.com' },
				{ '@type': 'FAQPage', mainEntity: [{ '@type': 'Question', name: 'Q?' }, { '@type': 'Thing' }] },
			],
		}));
		expect(b.type).toBe('WebSite, FAQPage');
		const msgs = b.details.map((d) => d.message);
		expect(msgs).toContain('Question is missing required "acceptedAnswer"');
		expect(msgs).toContain('FAQPage mainEntity items must be @type Question');
	});
	it('checks URLs and dates', () => {
		const b = validateBlock(JSON.stringify({ '@context': 'https://schema.org', '@type': 'BlogPosting', headline: 'H', image: 'not a url', datePublished: 'March 3 2024', author: { '@type': 'Person', name: 'P' } }));
		const msgs = b.details.map((d) => d.message).join('\n');
		expect(msgs).toContain('image is not a valid absolute URL');
		expect(msgs).toContain('datePublished should be an ISO 8601 date');
		expect(b.valid).toBe(true); // warnings only
	});
	it('accepts either-or properties', () => {
		const b = validateBlock(JSON.stringify({ '@context': 'https://schema.org', '@type': 'Offer', priceSpecification: { '@type': 'UnitPriceSpecification', price: 1 } }));
		expect(b.valid).toBe(true);
	});
});

describe('readSignals', () => {
	it('finds FAQs, breadcrumbs, videos, logo and socials', () => {
		const html = `<head><title>Pricing | Acme</title><meta name="description" content="Prices &amp; plans"></head>
			<a class="navbar_logo-link" href="/"><img src="/logo.svg" alt="Acme"></a>
			<nav aria-label="breadcrumb"><a href="/">Home</a><a href="/pricing">Pricing</a></nav>
			<details><summary>Is there a free plan?</summary><p>Yes, forever.</p></details>
			<details><summary>Can I cancel?</summary><p>Any time.</p></details>
			<iframe src="https://www.youtube.com/embed/abc"></iframe>
			<a href="https://www.linkedin.com/company/acme">in</a><a href="https://twitter.com/intent/tweet">share</a>`;
		const s = readSignals(html, 'https://acme.com/pricing');
		expect(s.description).toBe('Prices & plans');
		expect(s.faqs).toEqual([{ q: 'Is there a free plan?', a: 'Yes, forever.' }, { q: 'Can I cancel?', a: 'Any time.' }]);
		expect(s.crumbs.map((c) => c.url)).toEqual(['https://acme.com/', 'https://acme.com/pricing']);
		expect(s.videos).toEqual(['https://www.youtube.com/embed/abc']);
		expect(s.logo).toBe('https://acme.com/logo.svg');
		expect(s.sameAs).toEqual(['https://www.linkedin.com/company/acme']);
	});
});

describe('analyzeSchema', () => {
	it('suggests Organization and WebSite for a bare home page', () => {
		const r = analyzeSchema('<title>Acme — Billing</title><meta property="og:site_name" content="Acme">', 'https://acme.com/');
		expect(r.summary.blocks).toBe(0);
		expect(r.missing).toEqual(['Organization', 'WebSite']);
		const org = r.suggestions.find((s) => s.type === 'Organization')!;
		expect(org.jsonLd).toMatchObject({ '@context': 'https://schema.org', '@type': 'Organization', name: 'Acme', url: 'https://acme.com/' });
		// suggested markup must itself validate without errors
		for (const s of r.suggestions) expect(validateBlock(JSON.stringify(s.jsonLd)).valid).toBe(true);
	});
	it('does not suggest types already present, nested included', () => {
		const html = ld({ '@context': 'https://schema.org', '@type': 'WebSite', name: 'A', url: 'https://a.com', publisher: { '@type': 'Organization', name: 'A' } });
		const r = analyzeSchema(html, 'https://a.com/');
		expect(r.summary.types).toEqual(['Organization', 'WebSite']);
		expect(r.missing).toEqual([]);
		expect(r.suggestions.map((s) => s.type)).not.toContain('Organization');
	});
	it('suggests FAQPage and BlogPosting from page content', () => {
		const html = `<meta property="og:type" content="article"><title>How to bill | Acme</title>
			<details><summary>What?</summary>This.</details><details><summary>Why?</summary>Because.</details>` + ld({ '@context': 'https://schema.org', '@type': 'Organization', name: 'Acme' });
		const r = analyzeSchema(html, 'https://acme.com/blog/how-to-bill');
		const types = r.suggestions.map((s) => s.type);
		expect(types).toContain('FAQPage');
		expect(types).toContain('BlogPosting');
		expect(r.summary.warnings).toBeGreaterThan(0);
		expect(r.blocks[0]).not.toHaveProperty('data');
	});
});

describe('noise control', () => {
	it('counts Organization subtypes and skips recommended props on nested nodes', () => {
		const html = ld({ '@context': 'https://schema.org', '@type': 'NewsMediaOrganization', name: 'N', url: 'https://n.com', logo: 'https://n.com/l.png', sameAs: 'https://x.com/n', founder: [{ '@type': 'Person', name: 'F' }] });
		const r = analyzeSchema(html, 'https://n.com/news');
		expect(r.summary.warnings).toBe(0);
		expect(r.missing).toEqual(['WebSite']);
		expect(validateBlock(JSON.stringify({ '@context': 'https://schema.org', '@type': 'Product', name: 'P' })).details.map((d) => d.message)).toContain('Product is missing required "offers" or "review" or "aggregateRating"');
	});
	it('ignores rhetorical headline questions outside an FAQ section', () => {
		const html = '<h2>Do you struggle with churn?</h2><p>We help.</p><h2>Which products drive repeat buys?</h2><p>Find out.</p>';
		expect(readSignals(html, 'https://a.com/').faqs).toEqual([]);
		const withFaq = '<section class="faq_component"><h3>Is it free?</h3><p>Yes.</p><h3>Can I cancel?</h3><p>Any time.</p></section>';
		expect(readSignals(withFaq, 'https://a.com/').faqs).toHaveLength(2);
	});
});

describe('review fixes', () => {
	it('stays fast on hostile HTML', () => {
		const t = Date.now();
		analyzeSchema('<details><summary>'.repeat(120_000), 'https://a.com/');
		analyzeSchema('<script type=application/ld+json>'.repeat(60_000), 'https://a.com/');
		analyzeSchema('<meta name="x" '.repeat(120_000), 'https://a.com/');
		expect(Date.now() - t).toBeLessThan(5000);
	});
	it('normalises schema.org URLs in @type arrays', () => {
		const b = validateBlock(JSON.stringify({ '@context': 'https://schema.org', '@type': ['http://schema.org/Product'] }));
		expect(b.type).toBe('Product');
		expect(b.valid).toBe(false);
	});
	it('handles @graph given as an object, nested arrays and odd shapes', () => {
		expect(validateBlock(JSON.stringify({ '@context': 'https://schema.org', '@graph': { '@type': 'WebSite' } })).details.map((d) => d.message)).toContain('WebSite is missing required "name"');
		expect(validateBlock(JSON.stringify([[{ '@context': 'https://schema.org', '@type': 'WebSite', name: 'A', url: 'https://a.com' }]])).valid).toBe(true);
		for (const raw of ['null', '3', '"x"', '[]', '{"@type":null}', '{"@context":"https://schema.org","@type":"Event","location":null}']) {
			expect(() => validateBlock(raw)).not.toThrow();
		}
	});
	it('does not flag @id reference nodes', () => {
		const b = validateBlock(JSON.stringify({ '@context': 'https://schema.org', '@type': 'BlogPosting', headline: 'H', author: { '@type': 'Person', '@id': 'https://a.com/#me' }, image: { '@type': 'ImageObject', '@id': 'https://a.com/#logo' } }));
		expect(b.details.filter((d) => d.severity === 'error')).toEqual([]);
	});
	it('keeps the original meaning of missing on inner pages', () => {
		expect(analyzeSchema('<title>P</title>', 'https://a.com/p').missing).toEqual(['Organization', 'WebSite']);
	});
	it('checks Event location address', () => {
		const b = validateBlock(JSON.stringify({ '@context': 'https://schema.org', '@type': 'Event', name: 'E', startDate: '2026-01-01', location: { '@type': 'Place', name: 'Hall' } }));
		expect(b.details.map((d) => d.message)).toContain('Event location needs an address (or use VirtualLocation)');
	});
	it('leaves unknown values out of suggestions and lists them as todo', () => {
		const html = '<title>Demo | Acme</title><iframe src="https://player.vimeo.com/video/1"></iframe>' + ld({ '@context': 'https://schema.org', '@type': 'Organization', name: 'Acme' });
		const v = analyzeSchema(html, 'https://acme.com/demo').suggestions.find((s) => s.type === 'VideoObject')!;
		expect(v.todo).toContain('uploadDate');
		expect(JSON.stringify(v.jsonLd)).not.toMatch(/YYYY|…/);
	});
});
