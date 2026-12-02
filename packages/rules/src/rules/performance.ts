import type { RuleDefinition } from '../types.js';

export const performanceRules: RuleDefinition[] = [
  {
    id: 'perf-render-blocking-scripts',
    name: 'Avoid render-blocking scripts in <head>',
    description: 'Scripts in <head> without async/defer block page rendering.',
    category: 'performance',
    severity: 'warning',
    tags: ['js', 'performance'],
    check: (ctx) => {
      return ctx.scripts
        .filter((s) => s.location === 'head' && s.src && !s.async && !s.defer)
        .map((s) => ({
          ruleId: 'perf-render-blocking-scripts',
          severity: 'warning' as const,
          message: `Render-blocking script in <head>: ${s.src}`,
          target: `script[src="${s.src}"]`,
          suggestion: 'Add async or defer attribute, or move to end of <body>.',
        }));
    },
  },
  {
    id: 'perf-large-inline-scripts',
    name: 'Large inline scripts should be external',
    description: 'Inline scripts over 2KB should be moved to external files for caching.',
    category: 'performance',
    severity: 'info',
    tags: ['js', 'performance'],
    check: (ctx) => {
      return ctx.scripts
        .filter((s) => s.inline && s.inline.length > 2048)
        .map((s) => ({
          ruleId: 'perf-large-inline-scripts',
          severity: 'info' as const,
          message: `Large inline script (${Math.round((s.inline?.length ?? 0) / 1024)}KB)`,
          suggestion: 'Move to an external file for better caching.',
        }));
    },
  },
  {
    id: 'perf-excessive-dom-depth',
    name: 'Avoid excessive DOM nesting',
    description: 'Deep DOM trees (>15 levels) hurt rendering performance.',
    category: 'performance',
    severity: 'warning',
    tags: ['html', 'performance'],
    check: (ctx) => {
      const depths = ctx.elements.map((e) => e.depth);
      const maxDepth = depths.length > 0 ? Math.max(...depths) : 0;
      if (maxDepth > 15) {
        return [
          {
            ruleId: 'perf-excessive-dom-depth',
            severity: 'warning' as const,
            message: `DOM nesting depth is ${maxDepth} levels (recommended: ≤15)`,
            suggestion: 'Flatten nested div structures in Webflow.',
          },
        ];
      }
      return [];
    },
  },
];
