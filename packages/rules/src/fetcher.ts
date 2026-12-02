export type FetchedPage = {
  html: string;
  css: string;
};

const PRIVATE_HOST_PATTERNS = [
  /^localhost$/i, /^.*\.localhost$/i, /^0\./, /^10\./, /^127\./, /^169\.254\./,
  /^192\.168\./, /^172\.(1[6-9]|2\d|3[01])\./, /^\[?::1\]?$/, /^\[?f[cd][0-9a-f]{2}:/i,
  /^\[?fe[89ab][0-9a-f]:/i,
];

export function assertPublicHttpUrl(value: string): URL {
  let parsed: URL;
  try { parsed = new URL(value); } catch { throw new Error('Invalid URL format'); }
  if (!['http:', 'https:'].includes(parsed.protocol)) throw new Error('URL must use http or https protocol');
  if (parsed.username || parsed.password) throw new Error('URL credentials are not allowed');
  if (PRIVATE_HOST_PATTERNS.some((pattern) => pattern.test(parsed.hostname))) throw new Error('Private network targets are not allowed');
  return parsed;
}

export async function fetchPage(
  url: string,
  options?: { timeout?: number; userAgent?: string },
): Promise<FetchedPage> {
  const timeout = options?.timeout ?? 15000;
  const userAgent = options?.userAgent ?? 'Armstrong-Evaluator/1.0';

  assertPublicHttpUrl(url);

  // Fetch the page HTML
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout);

  let html: string;
  try {
    // Follow redirects by hand so every hop is checked against private hosts.
    let current = url;
    let res: Response | undefined;
    for (let hop = 0; hop <= 5; hop++) {
      res = await fetch(current, {
        signal: controller.signal,
        headers: { 'User-Agent': userAgent },
        redirect: 'manual',
      });
      const location = res.status >= 300 && res.status < 400 ? res.headers.get('location') : null;
      if (!location) break;
      if (hop === 5) throw new Error('Too many redirects');
      current = assertPublicHttpUrl(new URL(location, current).href).href;
    }
    if (!res) throw new Error('No response');

    if (!res.ok) {
      throw new Error(`Failed to fetch page: ${res.status} ${res.statusText}`);
    }

    const declaredSize = Number(res.headers.get('content-length') ?? 0);
    if (declaredSize > 5_000_000) throw new Error('Page response exceeds the 5 MB scan limit');
    html = await res.text();
    if (Buffer.byteLength(html, 'utf8') > 5_000_000) throw new Error('Page response exceeds the 5 MB scan limit');
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      throw new Error(`Request timed out after ${timeout}ms`, { cause: err });
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }

  // Extract linked CSS URLs from the HTML
  const cssUrls: string[] = [];
  const linkRegex = /<link[^>]+rel=["']stylesheet["'][^>]+href=["']([^"']+)["'][^>]*>/gi;
  const linkRegex2 = /<link[^>]+href=["']([^"']+)["'][^>]+rel=["']stylesheet["'][^>]*>/gi;

  let match: RegExpExecArray | null;
  for (const regex of [linkRegex, linkRegex2]) {
    while ((match = regex.exec(html)) !== null) {
      const href = match[1];
      if (href && !cssUrls.includes(href)) {
        cssUrls.push(href);
      }
    }
  }

  // Fetch all CSS files (with per-request timeout)
  const cssTexts: string[] = [];
  for (const cssUrl of cssUrls.slice(0, 20)) {
    try {
      const absoluteUrl = cssUrl.startsWith('http')
        ? cssUrl
        : new URL(cssUrl, url).toString();
      assertPublicHttpUrl(absoluteUrl);

      const cssController = new AbortController();
      const cssTimer = setTimeout(() => cssController.abort(), timeout);

      try {
        const cssRes = await fetch(absoluteUrl, {
          signal: cssController.signal,
          headers: { 'User-Agent': userAgent },
        });

        if (cssRes.ok) {
          cssTexts.push(await cssRes.text());
        }
      } finally {
        clearTimeout(cssTimer);
      }
    } catch {
      // Skip CSS files that fail to load
    }
  }

  // Also extract inline <style> blocks
  const styleRegex = /<style[^>]*>([\s\S]*?)<\/style>/gi;
  while ((match = styleRegex.exec(html)) !== null) {
    if (match[1]) {
      cssTexts.push(match[1]);
    }
  }

  return {
    html,
    css: cssTexts.join('\n'),
  };
}
