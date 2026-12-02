/**
 * check_schema: rule-based JSON-LD validation and markup suggestions.
 * No AI, no network beyond fetching the page. Pure functions are exported for tests.
 * Rules follow Google's rich result guidelines (required vs recommended) and the
 * block types the Armstrong Suite schema review module used.
 */

export type Severity = 'error' | 'warning';

export interface SchemaIssue {
	severity: Severity;
	message: string;
	path?: string;
}

export interface SchemaBlock {
	type: string;
	valid: boolean;
	issues: string[];
	details: SchemaIssue[];
	data?: unknown;
}

export interface SchemaSuggestion {
	type: string;
	reason: string;
	jsonLd: Record<string, unknown>;
}

export interface SchemaResult {
	url: string;
	summary: { blocks: number; errors: number; warnings: number; types: string[] };
	blocks: SchemaBlock[];
	missing: string[];
	suggestions: SchemaSuggestion[];
}

type Node = Record<string, unknown>;

interface TypeRule {
	required: string[];
	recommended: string[];
}

// Property names: "a|b" means either is fine.
const RULES: Record<string, TypeRule> = {
	Organization: { required: ['name'], recommended: ['url', 'logo', 'sameAs'] },
	Corporation: { required: ['name'], recommended: ['url', 'logo', 'sameAs'] },
	LocalBusiness: { required: ['name', 'address'], recommended: ['telephone', 'url', 'openingHoursSpecification', 'geo'] },
	WebSite: { required: ['name', 'url'], recommended: ['potentialAction'] },
	WebPage: { required: ['name|headline'], recommended: ['url', 'description'] },
	Article: { required: ['headline'], recommended: ['author', 'datePublished', 'image', 'dateModified'] },
	BlogPosting: { required: ['headline'], recommended: ['author', 'datePublished', 'image', 'dateModified'] },
	NewsArticle: { required: ['headline'], recommended: ['author', 'datePublished', 'image', 'dateModified'] },
	FAQPage: { required: ['mainEntity'], recommended: [] },
	Question: { required: ['name', 'acceptedAnswer'], recommended: [] },
	Answer: { required: ['text'], recommended: [] },
	HowTo: { required: ['name', 'step'], recommended: ['totalTime', 'image'] },
	BreadcrumbList: { required: ['itemListElement'], recommended: [] },
	ListItem: { required: ['position'], recommended: ['name', 'item'] },
	Product: { required: ['name'], recommended: ['offers|review|aggregateRating', 'image', 'description', 'brand'] },
	SoftwareApplication: { required: ['name', 'offers|aggregateRating'], recommended: ['applicationCategory', 'operatingSystem'] },
	Offer: { required: ['price|priceSpecification', 'priceCurrency|priceSpecification'], recommended: ['availability', 'url'] },
	Event: { required: ['name', 'startDate', 'location'], recommended: ['endDate', 'image', 'description', 'offers', 'organizer'] },
	VideoObject: { required: ['name', 'thumbnailUrl', 'uploadDate'], recommended: ['description', 'contentUrl|embedUrl', 'duration'] },
	ImageObject: { required: ['contentUrl|url'], recommended: [] },
	MediaObject: { required: ['contentUrl|embedUrl|url'], recommended: ['name'] },
	Person: { required: ['name'], recommended: ['url', 'sameAs'] },
	Review: { required: ['author', 'reviewRating|reviewBody'], recommended: ['itemReviewed'] },
	AggregateRating: { required: ['ratingValue', 'ratingCount|reviewCount'], recommended: ['bestRating'] },
	JobPosting: { required: ['title', 'description', 'datePosted', 'hiringOrganization', 'jobLocation|jobLocationType'], recommended: ['validThrough', 'baseSalary', 'employmentType'] },
};

const URL_PROPS = new Set(['url', 'logo', 'image', 'thumbnailUrl', 'contentUrl', 'embedUrl', 'item', 'sameAs']);
const DATE_PROPS = new Set(['datePublished', 'dateModified', 'uploadDate', 'startDate', 'endDate', 'datePosted', 'validThrough']);
const ISO_DATE = /^\d{4}-\d{2}-\d{2}([T ]\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?)?$/;

export function decodeEntities(s: string): string {
	return s
		.replace(/&quot;/g, '"')
		.replace(/&#39;|&apos;/g, "'")
		.replace(/&lt;/g, '<')
		.replace(/&gt;/g, '>')
		.replace(/&nbsp;/g, ' ')
		.replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
		.replace(/&amp;/g, '&');
}

export function extractJsonLd(html: string): string[] {
	const out: string[] = [];
	const re = /<script\b[^>]*type\s*=\s*["']?application\/ld\+json["']?[^>]*>([\s\S]*?)<\/script>/gi;
	let m: RegExpExecArray | null;
	while ((m = re.exec(html))) {
		out.push(m[1].replace(/^\s*<!\[CDATA\[/, '').replace(/\]\]>\s*$/, '').trim());
	}
	return out;
}

/** Organization and its common subtypes (NewsMediaOrganization, Corporation, LocalBusiness, …). */
export function isOrgType(t: string): boolean {
	return /Organization$/.test(t) || ['Corporation', 'LocalBusiness', 'Store', 'ProfessionalService'].includes(t);
}

function typesOf(node: Node): string[] {
	const t = node['@type'];
	if (Array.isArray(t)) return t.filter((x): x is string => typeof x === 'string');
	return typeof t === 'string' ? [t.replace(/^https?:\/\/schema\.org\//, '')] : [];
}

function isEmpty(v: unknown): boolean {
	if (v === undefined || v === null) return true;
	if (typeof v === 'string') return v.trim() === '';
	if (Array.isArray(v)) return v.length === 0;
	return false;
}

function hasProp(node: Node, spec: string): boolean {
	return spec.split('|').some((p) => !isEmpty(node[p]));
}

function asArray(v: unknown): unknown[] {
	return Array.isArray(v) ? v : v === undefined ? [] : [v];
}

function checkUrlValue(v: unknown, path: string, issues: SchemaIssue[]) {
	for (const item of asArray(v)) {
		const s = typeof item === 'string' ? item : item && typeof item === 'object' ? ((item as Node).url ?? (item as Node)['@id'] ?? (item as Node).contentUrl) : undefined;
		if (typeof s !== 'string') continue;
		if (s.startsWith('#') || s.startsWith('/')) continue;
		try {
			const u = new URL(s);
			if (u.protocol !== 'http:' && u.protocol !== 'https:') throw new Error();
		} catch {
			issues.push({ severity: 'warning', message: `${path} is not a valid absolute URL: ${s.slice(0, 120)}`, path });
		}
	}
}

/** Validate one node (and nested typed nodes) recursively. */
export function validateNode(node: Node, path: string, issues: SchemaIssue[], depth = 0, top = depth === 0): void {
	if (depth > 8) return;
	const types = typesOf(node);
	if (depth === 0 && types.length === 0 && !node['@graph']) {
		issues.push({ severity: 'error', message: 'Missing @type', path });
	}
	for (const type of types) {
		const rule = RULES[type] ?? (isOrgType(type) ? RULES.Organization : undefined);
		if (!rule) continue;
		for (const req of rule.required) {
			if (!hasProp(node, req)) issues.push({ severity: 'error', message: `${type} is missing required "${req.replace(/\|/g, '" or "')}"`, path });
		}
		// Recommended properties only matter on top-level entities, not nested authors/publishers.
		if (top) for (const rec of rule.recommended) {
			if (!hasProp(node, rec)) issues.push({ severity: 'warning', message: `${type} should have "${rec.replace(/\|/g, '" or "')}"`, path });
		}
	}
	if (types.includes('FAQPage')) {
		const qs = asArray(node.mainEntity);
		qs.forEach((q, i) => {
			if (q && typeof q === 'object' && !typesOf(q as Node).includes('Question')) {
				issues.push({ severity: 'error', message: 'FAQPage mainEntity items must be @type Question', path: `${path}.mainEntity[${i}]` });
			}
		});
	}
	if (types.includes('BreadcrumbList')) {
		asArray(node.itemListElement).forEach((li, i) => {
			if (li && typeof li === 'object' && typeof (li as Node).position !== 'number' && !/^\d+$/.test(String((li as Node).position ?? ''))) {
				issues.push({ severity: 'error', message: 'Breadcrumb ListItem needs a numeric position', path: `${path}.itemListElement[${i}]` });
			}
		});
	}
	for (const [key, value] of Object.entries(node)) {
		if (key.startsWith('@')) continue;
		if (URL_PROPS.has(key)) checkUrlValue(value, `${path}.${key}`, issues);
		if (DATE_PROPS.has(key) && typeof value === 'string' && !ISO_DATE.test(value.trim())) {
			issues.push({ severity: 'warning', message: `${key} should be an ISO 8601 date (got "${value.slice(0, 40)}")`, path: `${path}.${key}` });
		}
		asArray(value).forEach((child, i) => {
			if (child && typeof child === 'object' && !Array.isArray(child)) {
				const childPath = Array.isArray(value) ? `${path}.${key}[${i}]` : `${path}.${key}`;
				validateNode(child as Node, childPath, issues, depth + 1);
			}
		});
	}
}

export function validateBlock(raw: string): SchemaBlock {
	let data: unknown;
	try {
		data = JSON.parse(raw);
	} catch (e) {
		const msg = `Invalid JSON: ${(e as Error).message}`;
		return { type: 'Invalid', valid: false, issues: [msg], details: [{ severity: 'error', message: msg }] };
	}
	const details: SchemaIssue[] = [];
	const roots = Array.isArray(data) ? data : [data];
	const typeNames: string[] = [];
	roots.forEach((root, i) => {
		const base = Array.isArray(data) ? `$[${i}]` : '$';
		if (!root || typeof root !== 'object') {
			details.push({ severity: 'error', message: 'JSON-LD must be an object', path: base });
			return;
		}
		const ctx = (root as Node)['@context'];
		const ctxStr = typeof ctx === 'string' ? ctx : ctx && typeof ctx === 'object' && !Array.isArray(ctx) ? String((ctx as Node)['@vocab'] ?? '') : Array.isArray(ctx) ? ctx.filter((c) => typeof c === 'string').join(' ') : '';
		if (!ctx) details.push({ severity: 'error', message: 'Missing @context (use "https://schema.org")', path: base });
		else if (ctxStr && !/schema\.org/i.test(ctxStr)) details.push({ severity: 'warning', message: `@context is not schema.org (${ctxStr.slice(0, 60)})`, path: base });
		else if (/^http:\/\//i.test(ctxStr)) details.push({ severity: 'warning', message: 'Use https://schema.org for @context', path: base });
		const graph = (root as Node)['@graph'];
		if (Array.isArray(graph)) {
			graph.forEach((g, j) => {
				if (g && typeof g === 'object') {
					const t = typesOf(g as Node);
					typeNames.push(...t);
					if (t.length === 0) details.push({ severity: 'error', message: 'Missing @type', path: `${base}.@graph[${j}]` });
					validateNode(g as Node, `${base}.@graph[${j}]`, details, 1, true);
				}
			});
		} else {
			typeNames.push(...typesOf(root as Node));
			validateNode(root as Node, base, details);
		}
	});
	const type = typeNames.length ? [...new Set(typeNames)].join(', ') : 'Unknown';
	return {
		type,
		valid: !details.some((d) => d.severity === 'error'),
		issues: details.map((d) => `${d.severity === 'error' ? 'Error' : 'Warning'}: ${d.message}${d.path && d.path !== '$' ? ` (${d.path})` : ''}`),
		details,
		data,
	};
}

/** Every @type present anywhere in the blocks, nested included. */
export function collectTypes(blocks: SchemaBlock[]): Set<string> {
	const seen = new Set<string>();
	const walk = (v: unknown, depth: number) => {
		if (depth > 10 || !v || typeof v !== 'object') return;
		if (Array.isArray(v)) return v.forEach((x) => walk(x, depth + 1));
		typesOf(v as Node).forEach((t) => seen.add(t));
		Object.values(v as Node).forEach((x) => walk(x, depth + 1));
	};
	blocks.forEach((b) => walk(b.data, 0));
	return seen;
}

function stripTags(s: string): string {
	return decodeEntities(s.replace(/<script[\s\S]*?<\/script>/gi, '').replace(/<style[\s\S]*?<\/style>/gi, '').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
}

function meta(html: string, key: string): string | undefined {
	const re = new RegExp(`<meta\\b[^>]*(?:property|name)\\s*=\\s*["']${key.replace(/[:.]/g, '\\$&')}["'][^>]*>`, 'i');
	const tag = html.match(re)?.[0];
	const c = tag?.match(/content\s*=\s*"([^"]*)"|content\s*=\s*'([^']*)'/i);
	const v = c?.[1] ?? c?.[2];
	return v ? decodeEntities(v).trim() : undefined;
}

function abs(u: string | undefined, base: string): string | undefined {
	if (!u) return undefined;
	try {
		return new URL(u, base).toString();
	} catch {
		return undefined;
	}
}

export interface PageSignals {
	title?: string;
	description?: string;
	image?: string;
	siteName?: string;
	ogType?: string;
	logo?: string;
	isHome: boolean;
	faqs: Array<{ q: string; a: string }>;
	crumbs: Array<{ name: string; url: string }>;
	videos: string[];
	published?: string;
	author?: string;
	sameAs: string[];
}

const SOCIAL = /^(https?:)?\/\/(www\.)?(twitter\.com|x\.com|linkedin\.com|facebook\.com|instagram\.com|youtube\.com|github\.com|tiktok\.com)\/[^"'\s]+/i;

export function readSignals(html: string, pageUrl: string): PageSignals {
	const u = new URL(pageUrl);
	const rawTitle = meta(html, 'og:title') ?? stripTags(html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? '');
	const faqs: Array<{ q: string; a: string }> = [];
	// <details><summary>Q</summary>A</details>
	for (const m of html.matchAll(/<details\b[^>]*>\s*<summary\b[^>]*>([\s\S]*?)<\/summary>([\s\S]*?)<\/details>/gi)) {
		const q = stripTags(m[1]);
		const a = stripTags(m[2]);
		if (q && a) faqs.push({ q, a });
	}
	// Headings ending in "?" followed by a paragraph (common Webflow FAQ accordions).
	// Only inside an FAQ section, so rhetorical marketing headlines don't count.
	const faqStart = html.search(/class\s*=\s*["'][^"']*\bfaqs?\b[^"']*["']|class\s*=\s*["'][^"']*faq[_-][^"']*["']|>\s*(?:FAQs?|Frequently asked questions)\s*</i);
	if (faqs.length < 2 && faqStart >= 0) {
		for (const m of html.slice(faqStart).matchAll(/<(h[2-6]|div)\b[^>]*>([^<]{8,200}\?)\s*<\/\1>[\s\S]{0,600}?<p\b[^>]*>([\s\S]*?)<\/p>/gi)) {
			const q = stripTags(m[2]);
			const a = stripTags(m[3]);
			if (q && a && !faqs.some((f) => f.q === q)) faqs.push({ q, a });
			if (faqs.length >= 20) break;
		}
	}
	const crumbs: Array<{ name: string; url: string }> = [];
	const nav = html.match(/<(nav|ol|ul|div)\b[^>]*(?:aria-label\s*=\s*["']breadcrumbs?["']|class\s*=\s*["'][^"']*breadcrumb[^"']*["'])[^>]*>([\s\S]*?)<\/\1>/i)?.[2];
	if (nav) {
		for (const a of nav.matchAll(/<a\b[^>]*href\s*=\s*["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi)) {
			const url = abs(a[1], pageUrl);
			const name = stripTags(a[2]);
			if (url && name) crumbs.push({ name, url });
		}
	}
	const videos = [...html.matchAll(/<iframe\b[^>]*src\s*=\s*["']([^"']*(?:youtube\.com\/embed|youtube-nocookie\.com\/embed|player\.vimeo\.com|fast\.wistia)[^"']*)["']/gi)].map((m) => abs(m[1], pageUrl)!).filter(Boolean);
	const logoSrc = html.match(/<a\b[^>]*class\s*=\s*["'][^"']*(?:brand|logo)[^"']*["'][^>]*>[\s\S]{0,400}?<img\b[^>]*src\s*=\s*["']([^"']+)["']/i)?.[1] ?? html.match(/<img\b[^>]*(?:class|alt)\s*=\s*["'][^"']*logo[^"']*["'][^>]*src\s*=\s*["']([^"']+)["']/i)?.[1] ?? html.match(/<img\b[^>]*src\s*=\s*["']([^"']+)["'][^>]*(?:class|alt)\s*=\s*["'][^"']*logo[^"']*["']/i)?.[1];
	const sameAs = [...new Set([...html.matchAll(/href\s*=\s*["']([^"']+)["']/gi)].map((m) => m[1]).filter((h) => SOCIAL.test(h) && !/\/(share|intent|sharer)/i.test(h)))].slice(0, 8);
	return {
		title: rawTitle || undefined,
		description: meta(html, 'description') ?? meta(html, 'og:description'),
		image: abs(meta(html, 'og:image'), pageUrl),
		siteName: meta(html, 'og:site_name'),
		ogType: meta(html, 'og:type'),
		logo: abs(logoSrc, pageUrl),
		isHome: u.pathname === '/' || u.pathname === '',
		faqs: faqs.slice(0, 20),
		crumbs,
		videos: [...new Set(videos)].slice(0, 5),
		published: meta(html, 'article:published_time'),
		author: meta(html, 'author') ?? meta(html, 'article:author'),
		sameAs,
	};
}

function siteNameGuess(s: PageSignals, pageUrl: string): string {
	if (s.siteName) return s.siteName;
	const t = s.title ?? '';
	const parts = t.split(/\s[|\-–—]\s/);
	if (parts.length > 1) return (s.isHome ? parts[0] : parts[parts.length - 1]).trim();
	return s.isHome && t ? t : new URL(pageUrl).hostname.replace(/^www\./, '');
}

function clean(o: Record<string, unknown>): Record<string, unknown> {
	return Object.fromEntries(Object.entries(o).filter(([, v]) => !isEmpty(v)));
}

export function suggestMarkup(html: string, pageUrl: string, present: Set<string>): { missing: string[]; suggestions: SchemaSuggestion[] } {
	const s = readSignals(html, pageUrl);
	const origin = new URL(pageUrl).origin;
	const name = siteNameGuess(s, pageUrl);
	const has = (...t: string[]) => t.some((x) => present.has(x));
	const hasOrg = [...present].some(isOrgType);
	const out: SchemaSuggestion[] = [];
	const ctx = 'https://schema.org';

	if (!hasOrg) {
		out.push({
			type: 'Organization',
			reason: s.isHome ? 'Home pages should say who the company is (name, logo, social profiles).' : 'No Organization markup; usually added site-wide or on the home page.',
			jsonLd: clean({ '@context': ctx, '@type': 'Organization', name, url: origin + '/', logo: s.logo, sameAs: s.sameAs.length ? s.sameAs : undefined }),
		});
	}
	if (!has('WebSite') && s.isHome) {
		out.push({ type: 'WebSite', reason: 'Home page has no WebSite markup (site name in search results).', jsonLd: { '@context': ctx, '@type': 'WebSite', name, url: origin + '/' } });
	}
	if (s.faqs.length >= 2 && !has('FAQPage')) {
		out.push({
			type: 'FAQPage',
			reason: `Found ${s.faqs.length} question-and-answer pairs on the page.`,
			jsonLd: { '@context': ctx, '@type': 'FAQPage', mainEntity: s.faqs.map((f) => ({ '@type': 'Question', name: f.q, acceptedAnswer: { '@type': 'Answer', text: f.a.slice(0, 1000) } })) },
		});
	}
	if (s.crumbs.length >= 2 && !has('BreadcrumbList')) {
		out.push({
			type: 'BreadcrumbList',
			reason: 'Page shows a breadcrumb trail.',
			jsonLd: { '@context': ctx, '@type': 'BreadcrumbList', itemListElement: s.crumbs.map((c, i) => ({ '@type': 'ListItem', position: i + 1, name: c.name, item: c.url })) },
		});
	}
	const looksArticle = s.ogType === 'article' || !!s.published || /\/(blog|news|articles?|posts?|insights|resources)\/[^/]+/i.test(new URL(pageUrl).pathname);
	if (looksArticle && !has('Article', 'BlogPosting', 'NewsArticle')) {
		out.push({
			type: 'BlogPosting',
			reason: 'Looks like an article or blog post.',
			jsonLd: clean({ '@context': ctx, '@type': 'BlogPosting', headline: s.title, description: s.description, image: s.image, datePublished: s.published ?? 'YYYY-MM-DD', author: { '@type': s.author ? 'Person' : 'Organization', name: s.author ?? name }, publisher: { '@type': 'Organization', name, logo: s.logo } , mainEntityOfPage: pageUrl }),
		});
	}
	if (s.videos.length && !has('VideoObject')) {
		out.push({
			type: 'VideoObject',
			reason: `Page embeds ${s.videos.length} video${s.videos.length > 1 ? 's' : ''}.`,
			jsonLd: clean({ '@context': ctx, '@type': 'VideoObject', name: s.title ?? 'Video title', description: s.description ?? 'Video description', thumbnailUrl: s.image ?? 'https://…/thumbnail.jpg', uploadDate: 'YYYY-MM-DD', embedUrl: s.videos[0] }),
		});
	}
	if (!s.isHome && !has('WebPage', 'AboutPage', 'ContactPage', 'CollectionPage', 'FAQPage', 'Article', 'BlogPosting', 'NewsArticle') && out.length === 0) {
		out.push({ type: 'WebPage', reason: 'Basic page markup with name and description.', jsonLd: clean({ '@context': ctx, '@type': 'WebPage', name: s.title, description: s.description, url: pageUrl }) });
	}
	const missing = out.filter((x) => ['Organization', 'WebSite'].includes(x.type)).map((x) => x.type);
	return { missing, suggestions: out };
}

/** Analyse already-fetched HTML. */
export function analyzeSchema(html: string, url: string): SchemaResult {
	const blocks = extractJsonLd(html).map(validateBlock);
	const present = collectTypes(blocks);
	const { missing, suggestions } = suggestMarkup(html, url, present);
	const all = blocks.flatMap((b) => b.details);
	return {
		url,
		summary: {
			blocks: blocks.length,
			errors: all.filter((d) => d.severity === 'error').length,
			warnings: all.filter((d) => d.severity === 'warning').length,
			types: [...present].sort(),
		},
		// Drop parsed data from output; the user already has it on the page.
		blocks: blocks.map(({ data: _d, ...rest }) => rest),
		missing,
		suggestions,
	};
}
