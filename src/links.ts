import { validateUrl } from './page';

/**
 * check_links: rule-based broken-link scan for one page or a sitemap.
 * No AI. Every broken link comes back with a suggested fix.
 */

export const LIMITS = {
	maxPages: 20,
	maxLinks: 150,
	maxRedirects: 5,
	timeoutMs: 8000,
	concurrency: 6,
	maxBody: 2 * 1024 * 1024,
	/** total outbound requests per call (Workers paid plan allows 1000 subrequests) */
	maxRequests: 400,
	/** stop starting new requests after this, and return what we have */
	deadlineMs: 25000,
};

class BudgetError extends Error {
	constructor() {
		super('request budget used up');
		this.name = 'BudgetError';
	}
}

/** Wrap fetch with a shared request count and an overall deadline. */
function budgeted(f: FetchFn, maxRequests: number, deadlineMs: number): FetchFn {
	let used = 0;
	const end = Date.now() + deadlineMs;
	return (u, i) => {
		if (used >= maxRequests || Date.now() > end) return Promise.reject(new BudgetError());
		used++;
		return f(u, i);
	};
}

const USER_AGENT = 'ArmstrongMCP/1.0 link-check (+https://armstrong.so/mcp)';

type FetchFn = (input: string, init?: RequestInit) => Promise<Response>;
export interface Deps {
	fetch?: FetchFn;
	maxRequests?: number;
}

export interface FoundLink {
	url: string;
	text: string;
	kind: 'link' | 'image';
}

export interface LinkIssue {
	url: string;
	status: number; // 0 = no response
	error?: string;
	linkText: string;
	foundOn: string[];
	internal: boolean;
	fix: string;
	suggestedUrl?: string;
}

export interface CheckLinksResult {
	source: string;
	pagesChecked: number;
	linksChecked: number;
	skipped: number;
	/** links found but not checked because the request or time budget ran out */
	notChecked: number;
	truncated: boolean;
	broken: LinkIssue[];
	redirects: LinkIssue[];
	pageErrors: { page: string; error: string }[];
}

// ---------- parsing ----------

function decode(s: string): string {
	return s
		.replace(/&amp;/g, '&')
		.replace(/&quot;/g, '"')
		.replace(/&#39;/g, "'")
		.replace(/&lt;/g, '<')
		.replace(/&gt;/g, '>');
}

function attr(tag: string, name: string): string | null {
	const m = tag.match(new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i'));
	if (!m) return null;
	return decode((m[1] ?? m[2] ?? m[3] ?? '').trim());
}

function stripTags(s: string): string {
	return decode(s.replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim().slice(0, 80);
}

export function extractLinks(html: string, baseUrl: string): { links: FoundLink[]; placeholders: string[] } {
	let base = baseUrl;
	const baseTag = html.match(/<base\s[^>]*>/i);
	if (baseTag) {
		const href = attr(baseTag[0], 'href');
		if (href) {
			try {
				base = new URL(href, baseUrl).toString();
			} catch {}
		}
	}
	const seen = new Map<string, FoundLink>();
	const placeholders: string[] = [];
	const add = (raw: string | null, text: string, kind: FoundLink['kind']) => {
		if (raw === null) return;
		if (raw === '' || raw === '#') {
			if (kind === 'link') placeholders.push(text || '(no text)');
			return;
		}
		if (raw.startsWith('#') || /^(mailto|tel|javascript|data|sms|blob):/i.test(raw)) return;
		let u: URL;
		try {
			u = new URL(raw, base);
		} catch {
			return;
		}
		if (u.protocol !== 'http:' && u.protocol !== 'https:') return;
		u.hash = '';
		const key = u.toString();
		if (!seen.has(key)) seen.set(key, { url: key, text, kind });
		else if (!seen.get(key)!.text && text) seen.get(key)!.text = text;
	};
	const anchorRe = /<a\s[^>]*>([\s\S]*?)<\/a>/gi;
	let m: RegExpExecArray | null;
	while ((m = anchorRe.exec(html))) {
		const open = m[0].slice(0, m[0].indexOf('>') + 1);
		const text = stripTags(m[1]) || attr(open, 'aria-label') || attr(open, 'title') || '';
		add(attr(open, 'href'), text, 'link');
	}
	const imgRe = /<img\s[^>]*>/gi;
	while ((m = imgRe.exec(html))) {
		add(attr(m[0], 'src'), attr(m[0], 'alt') ?? '', 'image');
	}
	return { links: [...seen.values()], placeholders };
}

export function parseSitemap(xml: string): { pages: string[]; sitemaps: string[] } {
	const locs = (block: string) =>
		[...block.matchAll(/<loc>\s*([\s\S]*?)\s*<\/loc>/gi)].map((x) => decode(x[1].replace(/^<!\[CDATA\[([\s\S]*)\]\]>$/, '$1').trim()));
	if (/<sitemapindex/i.test(xml)) return { pages: [], sitemaps: locs(xml) };
	return { pages: locs(xml), sitemaps: [] };
}

// ---------- suggestions ----------

function levenshtein(a: string, b: string): number {
	const dp = Array.from({ length: b.length + 1 }, (_, i) => i);
	for (let i = 1; i <= a.length; i++) {
		let prev = dp[0];
		dp[0] = i;
		for (let j = 1; j <= b.length; j++) {
			const tmp = dp[j];
			dp[j] = Math.min(dp[j] + 1, dp[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
			prev = tmp;
		}
	}
	return dp[b.length];
}

function normPath(u: string): string {
	try {
		const p = new URL(u).pathname.toLowerCase().replace(/\/+$/, '');
		return p || '/';
	} catch {
		return u;
	}
}

export function closestUrl(target: string, known: string[]): string | undefined {
	const tp = normPath(target);
	const tLast = tp.split('/').pop() ?? '';
	let best: { url: string; score: number } | undefined;
	for (const k of known) {
		if (k === target) continue;
		const kp = normPath(k);
		if (kp === tp) return k; // only differs by case / trailing slash
		const kLast = kp.split('/').pop() ?? '';
		const score = Math.min(levenshtein(tp, kp), tLast && kLast ? levenshtein(tLast, kLast) + 1 : Infinity);
		if (!best || score < best.score) best = { url: k, score };
	}
	if (!best) return undefined;
	const limit = Math.max(2, Math.floor(tp.length * 0.3));
	return best.score <= limit ? best.url : undefined;
}

export function suggestFix(
	r: { url: string; status: number; internal: boolean; finalUrl?: string; error?: string },
	known: string[],
): { fix: string; suggestedUrl?: string } {
	if (r.status >= 300 && r.status < 400 && r.finalUrl) {
		return { fix: `Redirects (${r.status}). Point the link straight at the final URL.`, suggestedUrl: r.finalUrl };
	}
	if (r.error === 'dns') return { fix: 'The domain does not resolve (or the server could not be reached). Remove the link or replace it with a live source.' };
	if (r.error === 'timeout') return { fix: 'No response within 8s. Recheck later; if it stays down, replace or remove the link.' };
	if (r.error === 'bad-redirect') return { fix: 'The server sends a malformed redirect. Replace the link with the real destination.' };
	if (r.error === 'redirect-loop') return { fix: 'Redirect loop or too many redirects. Replace the link with the real destination.' };
	if (r.error === 'unreachable') return { fix: 'The server dropped the connection. Recheck later; if it keeps failing, replace or remove the link.' };
	if (r.error === 'blocked') return { fix: 'Points to a private or blocked host. Replace it with a public URL.' };
	if (r.error) return { fix: `Could not connect (${r.error}). Check the URL is spelled right; replace or remove it.` };
	if (r.status === 404 || r.status === 410) {
		if (r.internal) {
			const s = closestUrl(r.url, known);
			if (s) return { fix: 'Page not found. A page with a similar address exists; link to it or add a 301 redirect.', suggestedUrl: s };
			return { fix: 'Page not found on this site. Link to the right page, or add a 301 redirect from this path.' };
		}
		try {
			const u = new URL(r.url);
			return { fix: `Page not found on ${u.hostname}. Link to the site's current page, or its homepage.`, suggestedUrl: `${u.origin}/` };
		} catch {
			return { fix: 'Page not found. Replace or remove the link.' };
		}
	}
	if (r.status === 401 || r.status === 403) return { fix: `Returns ${r.status} (login or bot block). Open it in a browser; if it works there, it is likely fine.` };
	if (r.status === 429) return { fix: 'Rate limited (429). Probably fine; recheck later.' };
	if (r.status >= 500) return { fix: `Server error (${r.status}). Recheck later; if it persists, replace or remove the link.` };
	return { fix: `Returned ${r.status}. Check the link by hand.` };
}

// ---------- fetching ----------

async function timedFetch(f: FetchFn, url: string, method: 'HEAD' | 'GET'): Promise<Response> {
	const c = new AbortController();
	const t = setTimeout(() => c.abort(), LIMITS.timeoutMs);
	try {
		return await f(url, { method, redirect: 'manual', signal: c.signal, headers: { 'User-Agent': USER_AGENT } });
	} finally {
		clearTimeout(t);
	}
}

function classifyError(e: unknown): string {
	const msg = String((e as Error)?.message ?? e);
	if (e instanceof BudgetError || /too many subrequests/i.test(msg)) return 'budget';
	if ((e as Error)?.name === 'AbortError' || /abort|timed? ?out/i.test(msg)) return 'timeout';
	if (/ENOTFOUND|getaddrinfo|dns|name not resolved|could not resolve|internal error; reference/i.test(msg)) return 'dns';
	if (/connection (lost|refused|reset)|ECONNREFUSED|ECONNRESET/i.test(msg)) return 'unreachable';
	return msg.slice(0, 120);
}

interface Probe {
	status: number;
	finalUrl: string;
	hops: number;
	error?: string;
}

/** Follow redirects by hand, validating every hop. */
async function probe(f: FetchFn, url: string, method: 'HEAD' | 'GET'): Promise<Probe & { res?: Response }> {
	let current = url;
	let firstStatus = 0;
	for (let hop = 0; hop <= LIMITS.maxRedirects; hop++) {
		try {
			validateUrl(current);
		} catch {
			return { status: 0, finalUrl: current, hops: hop, error: 'blocked' };
		}
		let res: Response;
		try {
			res = await timedFetch(f, current, method);
		} catch (e) {
			return { status: 0, finalUrl: current, hops: hop, error: classifyError(e) };
		}
		if (hop === 0) firstStatus = res.status;
		const loc = res.headers.get('location');
		if (res.status >= 300 && res.status < 400 && loc) {
			res.body?.cancel().catch(() => {});
			try {
				current = new URL(loc, current).toString();
			} catch {
				return { status: res.status, finalUrl: current, hops: hop, error: 'bad-redirect' };
			}
			continue;
		}
		// report the final status, but remember that it redirected
		const status = hop > 0 && res.status < 400 ? firstStatus : res.status;
		return { status, finalUrl: current, hops: hop, res };
	}
	return { status: 0, finalUrl: current, hops: LIMITS.maxRedirects, error: 'redirect-loop' };
}

async function checkOne(f: FetchFn, url: string): Promise<Probe> {
	let p = await probe(f, url, 'HEAD');
	p.res?.body?.cancel().catch(() => {});
	// many servers mishandle HEAD
	if (!p.error && [400, 403, 404, 405, 406, 429, 501].includes(p.status) || p.error === 'timeout') {
		const g = await probe(f, url, 'GET');
		g.res?.body?.cancel().catch(() => {});
		if (!g.error || p.error || g.error === 'budget') p = g;
	}
	return { status: p.status, finalUrl: p.finalUrl, hops: p.hops, error: p.error };
}

async function readText(res: Response): Promise<string> {
	const reader = res.body?.getReader();
	if (!reader) return '';
	const chunks: Uint8Array[] = [];
	let total = 0;
	while (true) {
		const { done, value } = await reader.read();
		if (done) break;
		total += value.length;
		if (total > LIMITS.maxBody) {
			reader.cancel().catch(() => {});
			break;
		}
		chunks.push(value);
	}
	const all = new Uint8Array(Math.min(total, LIMITS.maxBody));
	let pos = 0;
	for (const c of chunks) {
		if (pos + c.length > all.length) break;
		all.set(c, pos);
		pos += c.length;
	}
	return new TextDecoder('utf-8').decode(all.subarray(0, pos));
}

async function getText(f: FetchFn, url: string): Promise<{ finalUrl: string; text: string }> {
	const p = await probe(f, url, 'GET');
	if (p.error) throw new Error(p.error === 'blocked' ? `Blocked host: ${url}` : `Could not load ${url} (${p.error})`);
	if (!p.res || p.res.status >= 400) {
		p.res?.body?.cancel().catch(() => {});
		throw new Error(`Could not load ${url} (HTTP ${p.res?.status ?? p.status})`);
	}
	return { finalUrl: p.finalUrl, text: await readText(p.res) };
}

async function pool<T>(items: T[], n: number, fn: (t: T) => Promise<void>): Promise<void> {
	let i = 0;
	await Promise.all(
		Array.from({ length: Math.min(n, items.length) }, async () => {
			while (i < items.length) {
				const item = items[i++];
				try {
					await fn(item);
				} catch (e) {
					console.warn('check_links item failed', e);
				}
			}
		}),
	);
}

async function sitemapPages(f: FetchFn, sitemapUrl: string): Promise<string[]> {
	const { text } = await getText(f, sitemapUrl);
	const parsed = parseSitemap(text);
	const pages = [...parsed.pages];
	for (const sm of parsed.sitemaps.slice(0, 3)) {
		if (pages.length >= 500) break;
		try {
			pages.push(...parseSitemap((await getText(f, sm)).text).pages);
		} catch {}
	}
	return [...new Set(pages)];
}

// ---------- main ----------

export async function checkLinks(input: { url?: string; sitemap?: string }, deps: Deps = {}): Promise<CheckLinksResult> {
	const f = budgeted(deps.fetch ?? ((u, i) => fetch(u, i)), deps.maxRequests ?? LIMITS.maxRequests, LIMITS.deadlineMs);
	const source = input.sitemap || input.url;
	if (!source) throw new Error('Pass a url or sitemap');
	validateUrl(source);

	let pages: string[];
	let known: string[] = [];
	if (input.sitemap) {
		known = await sitemapPages(f, input.sitemap);
		if (known.length === 0) throw new Error('Sitemap has no <loc> entries');
		pages = known.slice(0, LIMITS.maxPages);
	} else {
		pages = [input.url!];
		try {
			known = await sitemapPages(f, `${new URL(input.url!).origin}/sitemap.xml`);
		} catch {}
	}
	let truncated = known.length > pages.length && !!input.sitemap;

	const result: CheckLinksResult = {
		source,
		pagesChecked: 0,
		linksChecked: 0,
		skipped: 0,
		notChecked: 0,
		truncated,
		broken: [],
		redirects: [],
		pageErrors: [],
	};

	// collect links from each page
	const targets = new Map<string, { text: string; foundOn: Set<string>; internal: boolean }>();
	const pageOk = new Set<string>();
	await pool(pages, LIMITS.concurrency, async (page) => {
		try {
			const { finalUrl, text } = await getText(f, page);
			pageOk.add(page);
			pageOk.add(finalUrl);
			result.pagesChecked++;
			const host = new URL(finalUrl).hostname.replace(/^www\./, '');
			const { links } = extractLinks(text, finalUrl);
			for (const l of links) {
				const internal = new URL(l.url).hostname.replace(/^www\./, '') === host;
				const t = targets.get(l.url) ?? { text: l.text, foundOn: new Set<string>(), internal };
				if (!t.text && l.text) t.text = l.text;
				t.foundOn.add(page);
				targets.set(l.url, t);
			}
		} catch (e) {
			result.pageErrors.push({ page, error: (e as Error).message });
		}
	});
	if (result.pagesChecked === 0 && result.pageErrors.length) throw new Error(result.pageErrors[0].error);

	let list = [...targets.entries()];
	// links pointing at private hosts are never fetched
	list = list.filter(([u]) => {
		try {
			validateUrl(u);
			return true;
		} catch {
			result.skipped++;
			return false;
		}
	});
	if (list.length > LIMITS.maxLinks) {
		result.truncated = true;
		list = list.slice(0, LIMITS.maxLinks);
	}
	known = [...new Set([...known, ...pageOk])];

	await pool(list, LIMITS.concurrency, async ([url, meta]) => {
		// pages we already loaded fine need no second request
		const p: Probe = pageOk.has(url) ? { status: 200, finalUrl: url, hops: 0 } : await checkOne(f, url);
		if (p.error === 'budget') {
			// ran out of requests or time: not checked, never reported as broken
			result.truncated = true;
			result.notChecked++;
			return;
		}
		result.linksChecked++;
		const base = { url, status: p.status, linkText: meta.text, foundOn: [...meta.foundOn].sort(), internal: meta.internal };
		const isBroken = !!p.error || p.status >= 400 || p.status === 0;
		if (isBroken) {
			result.broken.push({ ...base, ...(p.error ? { error: p.error } : {}), ...suggestFix({ ...base, error: p.error, finalUrl: p.finalUrl }, known) });
		} else if (p.hops > 0 && meta.internal) {
			// only flag internal redirects: those are ours to fix
			if (normPath(p.finalUrl) !== normPath(url) || new URL(p.finalUrl).protocol !== new URL(url).protocol) {
				result.redirects.push({ ...base, ...suggestFix({ ...base, status: p.status || 301, finalUrl: p.finalUrl }, known) });
			}
		}
	});

	result.broken.sort((a, b) => Number(b.internal) - Number(a.internal) || b.foundOn.length - a.foundOn.length || a.url.localeCompare(b.url));
	result.redirects.sort((a, b) => a.url.localeCompare(b.url));
	return result;
}
