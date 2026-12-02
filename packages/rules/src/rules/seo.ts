import type { RuleDefinition } from '../types.js';

export const seoRules: RuleDefinition[] = [
  {
    id: 'seo-meta-title',
    name: 'Page must have a title',
    description: 'Every page should have a unique, descriptive <title> tag.',
    category: 'seo',
    severity: 'error',
    tags: ['html', 'seo'],
    check: (ctx) => {
      if (!ctx.title || ctx.title.trim() === '') {
        return [
          {
            ruleId: 'seo-meta-title',
            severity: 'error' as const,
            message: 'Page is missing a <title> tag',
            suggestion: 'Set the page title in Webflow page settings.',
          },
        ];
      }
      if (ctx.title.length > 60) {
        return [
          {
            ruleId: 'seo-meta-title',
            severity: 'warning' as const,
            message: `Title is ${ctx.title.length} chars (recommended: ≤60)`,
            suggestion: 'Shorten the title for better search result display.',
          },
        ];
      }
      return [];
    },
  },
  {
    id: 'seo-meta-description',
    name: 'Page should have a meta description',
    description: 'A meta description helps search engines understand the page.',
    category: 'seo',
    severity: 'warning',
    tags: ['html', 'seo'],
    check: (ctx) => {
      const desc = ctx.meta['description'];
      if (!desc) {
        return [
          {
            ruleId: 'seo-meta-description',
            severity: 'warning' as const,
            message: 'Missing meta description',
            suggestion: 'Add a meta description in Webflow page settings (150-160 chars).',
          },
        ];
      }
      if (desc.length > 160) {
        return [
          {
            ruleId: 'seo-meta-description',
            severity: 'info' as const,
            message: `Meta description is ${desc.length} chars (recommended: ≤160)`,
            suggestion: 'Shorten for better search result display.',
          },
        ];
      }
      return [];
    },
  },
  {
    id: 'seo-single-h1',
    name: 'Page should have exactly one H1',
    description: 'Multiple H1 tags confuse search engines about the primary topic.',
    category: 'seo',
    severity: 'warning',
    tags: ['html', 'seo'],
    check: (ctx) => {
      const h1Count = ctx.elements.filter((e) => e.tag === 'h1').length;
      if (h1Count === 0) {
        return [
          {
            ruleId: 'seo-single-h1',
            severity: 'warning' as const,
            message: 'No H1 heading found',
            suggestion: 'Add a single H1 that describes the page content.',
          },
        ];
      }
      if (h1Count > 1) {
        return [
          {
            ruleId: 'seo-single-h1',
            severity: 'warning' as const,
            message: `Found ${h1Count} H1 headings (should be exactly 1)`,
            suggestion: 'Keep one H1 and change others to H2 or H3.',
          },
        ];
      }
      return [];
    },
  },
  {
    id: 'seo-og-tags',
    name: 'Page should have Open Graph tags',
    description: 'OG tags control how the page appears when shared on social media.',
    category: 'seo',
    severity: 'info',
    tags: ['html', 'seo'],
    check: (ctx) => {
      const missing = [];
      if (!ctx.meta['og:title']) missing.push('og:title');
      if (!ctx.meta['og:description']) missing.push('og:description');
      if (!ctx.meta['og:image']) missing.push('og:image');

      if (missing.length > 0) {
        return [
          {
            ruleId: 'seo-og-tags',
            severity: 'info' as const,
            message: `Missing OG tags: ${missing.join(', ')}`,
            suggestion: 'Set Open Graph settings in Webflow page settings.',
          },
        ];
      }
      return [];
    },
  },
];
