import { describe, it, expect } from 'vitest';
import { checkLinks, extractLinks, parseSitemap, suggestFix } from '../src/links';

type Route = { status: number; body?: string; location?: string; type?: string } | 'dns';

function mockFetch(routes: Record<string, Route>) {
	const calls: string[] = [];
	const fn = async (input: string, init?: RequestInit): Promise<Response> => {
		calls.push(`${init?.method ?? 'GET'} ${input}`);
		const r = routes[input];
		if (r === 'dns') throw new TypeError('getaddrinfo ENOTFOUND');
		if (!r) return new Response('nope', { status: 404 });
		const headers: Record<string, string> = { 'content-type': r.type ?? 'text/html' };
		if (r.location) headers.location = r.location;
		return new Response(init?.method === 'HEAD' ? null : (r.body ?? ''), { status: r.status, headers });
	};
	return { fn, calls };
}

describe('extractLinks', () => {
	it('finds anchors and images, resolves, dedupes and skips non-http', () => {
		const html = `
			<a href="/about">About</a><a href="/about">Again</a>
			<a href="https://ext.com/x">Ext</a>
			<a href="mailto:a@b.c">m</a><a href="tel:1">t</a><a href="javascript:void(0)">j</a>
			<a href="#top">anchor</a><a href="">empty</a><a href="#">hash</a>
			<img src="/img/a.png" alt="">`;
		const { links, placeholders } = extractLinks(html, 'https://site.com/page');
		expect(links.map((l) => l.url).sort()).toEqual([
			'https://ext.com/x',
			'https://site.com/about',
			'https://site.com/img/a.png',
		]);
		expect(links.find((l) => l.url === 'https://site.com/about')?.text).toBe('About');
		expect(placeholders).toHaveLength(2);
	});
});

describe('parseSitemap', () => {
	it('reads loc entries', () => {
		const xml = '<urlset><url><loc>https://s.com/</loc></url><url><loc> https://s.com/a </loc></url></urlset>';
		expect(parseSitemap(xml)).toEqual({ pages: ['https://s.com/', 'https://s.com/a'], sitemaps: [] });
	});
	it('reads sitemap index entries', () => {
		const xml = '<sitemapindex><sitemap><loc>https://s.com/s1.xml</loc></sitemap></sitemapindex>';
		expect(parseSitemap(xml)).toEqual({ pages: [], sitemaps: ['https://s.com/s1.xml'] });
	});
});

describe('suggestFix', () => {
	const known = ['https://s.com/pricing', 'https://s.com/blog/hello-world', 'https://s.com/about'];
	it('suggests the closest known page for an internal 404', () => {
		const s = suggestFix({ url: 'https://s.com/priceing', status: 404, internal: true }, known);
		expect(s.suggestedUrl).toBe('https://s.com/pricing');
	});
	it('suggests the final URL for redirects', () => {
		const s = suggestFix({ url: 'http://s.com/a', status: 301, internal: true, finalUrl: 'https://s.com/about' }, known);
		expect(s.suggestedUrl).toBe('https://s.com/about');
	});
	it('explains a dead domain', () => {
		const s = suggestFix({ url: 'https://gone.example/x', status: 0, internal: false, error: 'dns' }, known);
		expect(s.fix).toMatch(/domain/i);
	});
});

describe('checkLinks', () => {
	it('reports broken and redirected links on a page with fixes', async () => {
		const { fn } = mockFetch({
			'https://s.com/': {
				status: 200,
				body: '<a href="/pricng">Pricing</a><a href="/pricing">Pricing</a><a href="/old">Old</a><a href="https://dead.example/">Dead</a><a href="/err">Err</a>',
			},
			'https://s.com/pricing': { status: 200 },
			'https://s.com/old': { status: 301, location: '/pricing' },
			'https://dead.example/': 'dns',
			'https://s.com/err': { status: 500 },
			'https://s.com/sitemap.xml': { status: 200, type: 'application/xml', body: '<urlset><url><loc>https://s.com/pricing</loc></url></urlset>' },
		});
		const r = await checkLinks({ url: 'https://s.com/' }, { fetch: fn });
		expect(r.pagesChecked).toBe(1);
		expect(r.linksChecked).toBe(5);
		const byUrl = Object.fromEntries(r.broken.map((b) => [b.url, b]));
		expect(Object.keys(byUrl).sort()).toEqual(['https://dead.example/', 'https://s.com/err', 'https://s.com/pricng']);
		expect(byUrl['https://s.com/pricng'].suggestedUrl).toBe('https://s.com/pricing');
		expect(byUrl['https://s.com/pricng'].foundOn).toEqual(['https://s.com/']);
		expect(byUrl['https://s.com/pricng'].linkText).toBe('Pricing');
		expect(r.redirects[0]).toMatchObject({ url: 'https://s.com/old', suggestedUrl: 'https://s.com/pricing' });
	});

	it('crawls pages from a sitemap', async () => {
		const { fn } = mockFetch({
			'https://s.com/sitemap.xml': { status: 200, type: 'application/xml', body: '<urlset><url><loc>https://s.com/a</loc></url><url><loc>https://s.com/b</loc></url></urlset>' },
			'https://s.com/a': { status: 200, body: '<a href="/b">b</a><a href="/missing">m</a>' },
			'https://s.com/b': { status: 200, body: '<a href="/missing">m</a>' },
		});
		const r = await checkLinks({ sitemap: 'https://s.com/sitemap.xml' }, { fetch: fn });
		expect(r.pagesChecked).toBe(2);
		expect(r.broken).toHaveLength(1);
		expect(r.broken[0].foundOn.sort()).toEqual(['https://s.com/a', 'https://s.com/b']);
	});

	it('falls back to GET when HEAD is not allowed', async () => {
		const calls: string[] = [];
		const fn = async (input: string, init?: RequestInit) => {
			calls.push(`${init?.method ?? 'GET'} ${input}`);
			if (input === 'https://s.com/') return new Response('<a href="/h">h</a>', { status: 200 });
			if (input === 'https://s.com/h') return new Response(null, { status: init?.method === 'HEAD' ? 405 : 200 });
			return new Response(null, { status: 404 });
		};
		const r = await checkLinks({ url: 'https://s.com/' }, { fetch: fn });
		expect(r.broken).toHaveLength(0);
		expect(calls).toContain('GET https://s.com/h');
	});

	it('refuses private hosts and requires an input', async () => {
		await expect(checkLinks({ url: 'http://localhost/' }, { fetch: mockFetch({}).fn })).rejects.toThrow();
		await expect(checkLinks({}, { fetch: mockFetch({}).fn })).rejects.toThrow(/url or sitemap/);
	});

	it('stops at the request budget and never reports unchecked links as broken', async () => {
		const body = Array.from({ length: 10 }, (_, i) => `<a href="/p${i}">p</a>`).join('');
		const routes: Record<string, Route> = { 'https://s.com/': { status: 200, body } };
		for (let i = 0; i < 10; i++) routes[`https://s.com/p${i}`] = { status: 200 };
		const r = await checkLinks({ url: 'https://s.com/' }, { fetch: mockFetch(routes).fn, maxRequests: 5 });
		expect(r.broken).toHaveLength(0);
		expect(r.truncated).toBe(true);
		expect(r.notChecked).toBeGreaterThan(0);
		expect(r.linksChecked + r.notChecked).toBe(10);
	});

	it('survives a malformed Location header', async () => {
		const { fn } = mockFetch({
			'https://s.com/': { status: 200, body: '<a href="/bad">bad</a>' },
			'https://s.com/bad': { status: 302, location: 'http://[oops' },
		});
		const r = await checkLinks({ url: 'https://s.com/' }, { fetch: fn });
		expect(r.broken[0]).toMatchObject({ url: 'https://s.com/bad', error: 'bad-redirect' });
	});

	it('reads CDATA sitemap entries', () => {
		expect(parseSitemap('<urlset><url><loc><![CDATA[https://s.com/a]]></loc></url></urlset>').pages).toEqual(['https://s.com/a']);
	});

	it('does not fetch private link targets', async () => {
		const { fn, calls } = mockFetch({ 'https://s.com/': { status: 200, body: '<a href="http://127.0.0.1/admin">x</a>' } });
		const r = await checkLinks({ url: 'https://s.com/' }, { fetch: fn });
		expect(calls.some((c) => c.includes('127.0.0.1'))).toBe(false);
		expect(r.skipped).toBe(1);
	});
});
