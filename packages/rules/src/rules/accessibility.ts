import type { RuleDefinition } from '../types.js';

export const accessibilityRules: RuleDefinition[] = [
  {
    id: 'a11y-img-alt',
    name: 'Images must have alt text',
    description: 'All <img> elements should have meaningful alt attributes for screen readers.',
    category: 'accessibility',
    severity: 'error',
    tags: ['html', 'a11y', 'webflow'],
    check: (ctx) => {
      return ctx.elements
        .filter((el) => el.tag === 'img' && !el.attributes['alt'])
        .map((el) => ({
          ruleId: 'a11y-img-alt',
          severity: 'error' as const,
          message: 'Image missing alt attribute',
          target: el.id ? `#${el.id}` : `img.${el.classes[0] ?? '(no class)'}`,
          suggestion: 'Add a descriptive alt attribute or alt="" for decorative images.',
        }));
    },
  },
  {
    id: 'a11y-heading-order',
    name: 'Heading hierarchy should be sequential',
    description: 'Headings should follow a logical order (h1 → h2 → h3) without skipping levels.',
    category: 'accessibility',
    severity: 'warning',
    tags: ['html', 'a11y'],
    check: (ctx) => {
      const headings = ctx.elements.filter((el) =>
        ['h1', 'h2', 'h3', 'h4', 'h5', 'h6'].includes(el.tag),
      );

      const violations = [];
      let prevLevel = 0;

      for (const h of headings) {
        const level = parseInt(h.tag.slice(1), 10);
        if (prevLevel > 0 && level > prevLevel + 1) {
          violations.push({
            ruleId: 'a11y-heading-order',
            severity: 'warning' as const,
            message: `Heading level skipped: h${prevLevel} → h${level}`,
            target: `${h.tag}${h.classes[0] ? '.' + h.classes[0] : ''}`,
            suggestion: `Use h${prevLevel + 1} instead of h${level}.`,
          });
        }
        prevLevel = level;
      }

      return violations;
    },
  },
  {
    id: 'a11y-link-text',
    name: 'Links should have descriptive text',
    description: 'Avoid generic link text like "click here" or "read more".',
    category: 'accessibility',
    severity: 'warning',
    tags: ['html', 'a11y'],
    check: (ctx) => {
      const genericTexts = ['click here', 'read more', 'learn more', 'here', 'link'];
      return ctx.elements
        .filter(
          (el) =>
            el.tag === 'a' &&
            el.textContent &&
            genericTexts.includes(el.textContent.toLowerCase().trim()),
        )
        .map((el) => ({
          ruleId: 'a11y-link-text',
          severity: 'warning' as const,
          message: `Link has generic text: "${el.textContent}"`,
          target: `a.${el.classes[0] ?? '(no class)'}`,
          suggestion: 'Use descriptive link text that explains the destination.',
        }));
    },
  },
];
