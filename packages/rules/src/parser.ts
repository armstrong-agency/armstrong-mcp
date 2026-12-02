import * as cheerio from 'cheerio';
import type { PageContext, PageElement, ScriptInfo, StyleInfo } from './types.js';

export type ParsedPage = {
  $: cheerio.CheerioAPI;
  css: string;
};

/**
 * Parse HTML + CSS into a Cheerio-backed ParsedPage (used by declarative rules).
 */
export function parsePage(html: string, css: string): ParsedPage {
  const $ = cheerio.load(html);
  return { $, css };
}

/**
 * Build a full PageContext from HTML (used by Sentinel's function-based rules).
 * Replaces Sentinel's regex-based parser with Cheerio for accuracy.
 */
export function buildPageContext(url: string, html: string): PageContext {
  const $ = cheerio.load(html);

  const title = $('title').first().text().trim();

  // Meta tags
  const meta: Record<string, string> = {};
  $('meta').each((_, el) => {
    const $el = $(el);
    const name = $el.attr('name') || $el.attr('property') || $el.attr('http-equiv');
    const content = $el.attr('content');
    if (name && content) {
      meta[name] = content;
    }
    const charset = $el.attr('charset');
    if (charset) meta['charset'] = charset;
  });

  // Elements
  const elements: PageElement[] = [];
  const tags = 'img,a,h1,h2,h3,h4,h5,h6,button,input,form,nav,main,header,footer,section,article,div,span,p,ul,ol,li,table,iframe,video,audio';
  $(tags).each((_, el) => {
    if (elements.length >= 500) return false;
    const $el = $(el);
    const tag = ((el as { tagName?: string }).tagName ?? '').toLowerCase();
    const id = $el.attr('id');
    const classStr = $el.attr('class') || '';
    const classes = classStr.split(/\s+/).filter(Boolean);

    const attributes: Record<string, string> = {};
    for (const name of ['href', 'src', 'alt', 'title', 'role', 'aria-label', 'type', 'name', 'action', 'target', 'rel', 'loading', 'width', 'height']) {
      const val = $el.attr(name);
      if (val) attributes[name] = val;
    }

    const textContent = $el.contents().filter((_, node) => node.type === 'text').text().trim() || undefined;

    elements.push({
      tag,
      ...(id ? { id } : {}),
      classes,
      attributes,
      ...(textContent ? { textContent } : {}),
      depth: $el.parents().length,
      childCount: $el.children().length,
    });
  });

  // Scripts
  const scripts: ScriptInfo[] = [];
  const headEnd = html.toLowerCase().indexOf('</head>');
  $('script').each((_, el) => {
    const $el = $(el);
    const src = $el.attr('src');
    const inline = $el.html()?.trim();
    const type = $el.attr('type');
    const offset = html.indexOf($.html(el) || '');
    const location = offset >= 0 && offset < headEnd ? 'head' : 'body';

    scripts.push({
      ...(src ? { src } : {}),
      ...(inline && !src ? { inline: inline.slice(0, 500) } : {}),
      async: $el.attr('async') !== undefined,
      defer: $el.attr('defer') !== undefined,
      ...(type ? { type } : {}),
      location: location as 'head' | 'body',
    });
  });

  // Styles
  const styles: StyleInfo[] = [];
  $('link[rel="stylesheet"]').each((_, el) => {
    const $el = $(el);
    const href = $el.attr('href');
    const media = $el.attr('media');
    if (href) {
      styles.push({ href, ...(media ? { media } : {}) });
    }
  });
  $('style').each((_, el) => {
    const $el = $(el);
    const media = $el.attr('media');
    const inline = $el.html()?.trim().slice(0, 2000);
    if (inline) {
      styles.push({ inline, ...(media ? { media } : {}) });
    }
  });

  // Webflow detection
  const isWebflow =
    html.includes('data-wf-site') ||
    html.includes('webflow.js') ||
    html.includes('Webflow');
  const siteId = $('[data-wf-site]').first().attr('data-wf-site');
  const pageId = $('[data-wf-page]').first().attr('data-wf-page');

  return {
    url,
    title,
    html,
    elements,
    scripts,
    styles,
    meta,
    webflow: {
      isWebflow,
      ...(siteId ? { siteId } : {}),
      ...(pageId ? { pageId } : {}),
    },
  };
}
