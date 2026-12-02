import type { RuleDefinition } from '../types.js';
import { accessibilityRules } from './accessibility.js';
import { performanceRules } from './performance.js';
import { seoRules } from './seo.js';
import { bestPracticesRules } from './best-practices.js';

/** All built-in rules */
export const builtinRules: RuleDefinition[] = [
  ...accessibilityRules,
  ...performanceRules,
  ...seoRules,
  ...bestPracticesRules,
];

export { accessibilityRules } from './accessibility.js';
export { performanceRules } from './performance.js';
export { seoRules } from './seo.js';
export { bestPracticesRules } from './best-practices.js';
