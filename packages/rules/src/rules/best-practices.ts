import type { RuleDefinition } from '../types.js';

export const bestPracticesRules: RuleDefinition[] = [
  {
    id: 'bp-viewport-meta',
    name: 'Page should have viewport meta tag',
    description: 'Required for responsive design on mobile devices.',
    category: 'best-practices',
    severity: 'error',
    tags: ['html', 'mobile'],
    check: (ctx) => {
      if (!ctx.meta['viewport']) {
        return [
          {
            ruleId: 'bp-viewport-meta',
            severity: 'error' as const,
            message: 'Missing viewport meta tag',
            suggestion:
              'Webflow usually adds this automatically. Check if it was removed from custom code.',
          },
        ];
      }
      return [];
    },
  },
  {
    id: 'bp-no-jquery-conflicts',
    name: 'Avoid loading multiple jQuery versions',
    description: 'Webflow includes jQuery. Loading another version causes conflicts.',
    category: 'best-practices',
    severity: 'error',
    tags: ['js', 'webflow'],
    check: (ctx) => {
      const jQueryScripts = ctx.scripts.filter(
        (s) => s.src && (s.src.includes('jquery') || s.src.includes('jQuery')),
      );
      // Webflow includes 1, so > 1 means conflict
      if (jQueryScripts.length > 1) {
        return [
          {
            ruleId: 'bp-no-jquery-conflicts',
            severity: 'error' as const,
            message: `Found ${jQueryScripts.length} jQuery scripts (Webflow includes one)`,
            target: jQueryScripts.map((s) => s.src).join(', '),
            suggestion: 'Remove extra jQuery includes. Use Webflow\'s bundled jQuery.',
          },
        ];
      }
      return [];
    },
  },
  {
    id: 'bp-https-resources',
    name: 'All resources should use HTTPS',
    description: 'Mixed content (HTTP resources on HTTPS pages) is blocked by browsers.',
    category: 'best-practices',
    severity: 'error',
    tags: ['security'],
    check: (ctx) => {
      const violations = [];
      for (const script of ctx.scripts) {
        if (script.src?.startsWith('http://')) {
          violations.push({
            ruleId: 'bp-https-resources',
            severity: 'error' as const,
            message: `HTTP script: ${script.src}`,
            target: script.src,
            suggestion: 'Change to HTTPS.',
          });
        }
      }
      for (const style of ctx.styles) {
        if (style.href?.startsWith('http://')) {
          violations.push({
            ruleId: 'bp-https-resources',
            severity: 'error' as const,
            message: `HTTP stylesheet: ${style.href}`,
            target: style.href,
            suggestion: 'Change to HTTPS.',
          });
        }
      }
      return violations;
    },
  },
  {
    id: 'bp-no-empty-links',
    name: 'Links should have an href',
    description: 'Empty href or "#" links create poor UX and accessibility issues.',
    category: 'best-practices',
    severity: 'warning',
    tags: ['html', 'webflow'],
    check: (ctx) => {
      return ctx.elements
        .filter((el) => {
          if (el.tag !== 'a') return false;
          const href = el.attributes['href'];
          return !href || href === '#' || href === '';
        })
        .map((el) => ({
          ruleId: 'bp-no-empty-links',
          severity: 'warning' as const,
          message: 'Link has empty or "#" href',
          target: `a.${el.classes[0] ?? '(no class)'}`,
          suggestion: 'Set the link URL in Webflow or remove the link wrapper.',
        }));
    },
  },
];
