import type { DeclarativeRule, DeclarativeRuleResult } from './types.js';
import type { ParsedPage } from './parser.js';

type RuleRunner = (rule: DeclarativeRule, page: ParsedPage) => DeclarativeRuleResult;

/**
 * Validate a regex pattern is safe from catastrophic backtracking (ReDoS).
 * Rejects patterns with nested quantifiers or excessive length.
 */
function isSafeRegex(pattern: string): boolean {
  if (pattern.length > 200) return false;
  try {
    new RegExp(pattern);
  } catch {
    return false;
  }
  // Reject nested quantifiers: (a+)+, (a*)+, (a{2,})*, etc.
  if (/([+*?]|\})\)([+*?]|\{)/.test(pattern)) return false;
  return true;
}

function classNaming(rule: DeclarativeRule, page: ParsedPage): DeclarativeRuleResult {
  const { $ } = page;
  const selector = rule.selector || '*';
  const pattern =
    rule.pattern && isSafeRegex(rule.pattern) ? new RegExp(rule.pattern) : null;
  const elements = $(selector);

  if (elements.length === 0) {
    if (rule.pattern === '^$') {
      return {
        ruleId: rule.id,
        description: rule.description,
        passed: true,
        message: rule.message.pass,
      };
    }
    return {
      ruleId: rule.id,
      description: rule.description,
      passed: false,
      message: rule.message.fail,
      details: `No elements found matching selector: ${selector}`,
    };
  }

  const classNames: string[] = [];
  elements.each((_, el) => {
    const cls = $(el).attr('class');
    if (cls) {
      cls.split(/\s+/).forEach((c) => classNames.push(c));
    }
  });

  if (!pattern) {
    return {
      ruleId: rule.id,
      description: rule.description,
      passed: classNames.length > 0,
      message: classNames.length > 0 ? rule.message.pass : rule.message.fail,
      details: `Found classes: ${classNames.join(', ')}`,
    };
  }

  const matching = classNames.filter((c) => pattern.test(c));

  return {
    ruleId: rule.id,
    description: rule.description,
    passed: matching.length > 0,
    message: matching.length > 0 ? rule.message.pass : rule.message.fail,
    details: matching.length > 0
      ? `Matching classes: ${matching.join(', ')}`
      : `Found classes: ${classNames.join(', ') || '(none)'}`,
  };
}

function domStructure(rule: DeclarativeRule, page: ParsedPage): DeclarativeRuleResult {
  const { $ } = page;
  const selector = rule.selector || '*';
  const elements = $(selector);

  return {
    ruleId: rule.id,
    description: rule.description,
    passed: elements.length > 0,
    message: elements.length > 0 ? rule.message.pass : rule.message.fail,
    details: `Found ${elements.length} element(s) matching: ${selector}`,
  };
}

function cssProperty(rule: DeclarativeRule, page: ParsedPage): DeclarativeRuleResult {
  const { $, css } = page;
  const selector = rule.selector || '*';
  const expected = rule.expected as string;
  const elements = $(selector);

  if (elements.length === 0) {
    return {
      ruleId: rule.id,
      description: rule.description,
      passed: false,
      message: rule.message.fail,
      details: `No elements found matching: ${selector}`,
    };
  }

  let found = false;
  const foundValues: string[] = [];

  elements.each((_, el) => {
    const style = $(el).attr('style') || '';
    if (expected && style.includes(expected)) {
      found = true;
      foundValues.push(`inline: ${style}`);
    }
  });

  if (!found && expected && css) {
    const cssLower = css.toLowerCase();
    const expectedLower = expected.toLowerCase();

    if (cssLower.includes(expectedLower)) {
      found = true;
      foundValues.push(`stylesheet: contains "${expected}"`);
    }

    if (expectedLower === 'grid') {
      const gridPattern = /display\s*:\s*grid/i;
      if (gridPattern.test(css)) {
        found = true;
        foundValues.push('stylesheet: display: grid');
      }
    }
  }

  return {
    ruleId: rule.id,
    description: rule.description,
    passed: found,
    message: found ? rule.message.pass : rule.message.fail,
    details: found
      ? `Found: ${foundValues.join('; ')}`
      : `Expected "${expected}" but not found in inline styles or stylesheets`,
  };
}

function elementCount(rule: DeclarativeRule, page: ParsedPage): DeclarativeRuleResult {
  const { $ } = page;
  const selector = rule.selector || '*';
  const expected = rule.expected as number;
  const count = $(selector).length;
  const passed = count >= expected;

  return {
    ruleId: rule.id,
    description: rule.description,
    passed,
    message: passed ? rule.message.pass : rule.message.fail,
    details: `Found ${count} element(s), expected at least ${expected}`,
  };
}

function attributeCheck(rule: DeclarativeRule, page: ParsedPage): DeclarativeRuleResult {
  const { $ } = page;
  const selector = rule.selector || '*';
  const elements = $(selector);

  if (elements.length === 0) {
    return {
      ruleId: rule.id,
      description: rule.description,
      passed: false,
      message: rule.message.fail,
      details: `No elements found matching: ${selector}`,
    };
  }

  const expected = rule.expected;
  if (typeof expected === 'string') {
    let found = false;
    elements.each((_, el) => {
      const attrs = (el as unknown as { attribs?: Record<string, string> }).attribs || {};
      if (Object.values(attrs).some((v) => v === expected)) {
        found = true;
      }
    });

    return {
      ruleId: rule.id,
      description: rule.description,
      passed: found,
      message: found ? rule.message.pass : rule.message.fail,
    };
  }

  return {
    ruleId: rule.id,
    description: rule.description,
    passed: elements.length > 0,
    message: elements.length > 0 ? rule.message.pass : rule.message.fail,
  };
}

function nestingDepth(rule: DeclarativeRule, page: ParsedPage): DeclarativeRuleResult {
  const { $ } = page;
  const selector = rule.selector || '*';
  const maxDepth = (rule.expected as number) || 5;
  const elements = $(selector);

  if (elements.length === 0) {
    return {
      ruleId: rule.id,
      description: rule.description,
      passed: false,
      message: rule.message.fail,
      details: `No elements found matching: ${selector}`,
    };
  }

  let deepest = 0;
  elements.each((_, el) => {
    let depth = 0;
    let current = $(el);
    while (current.parent().length > 0) {
      depth++;
      current = current.parent();
    }
    if (depth > deepest) deepest = depth;
  });

  const passed = deepest <= maxDepth;

  return {
    ruleId: rule.id,
    description: rule.description,
    passed,
    message: passed ? rule.message.pass : rule.message.fail,
    details: `Deepest nesting: ${deepest} levels (max allowed: ${maxDepth})`,
  };
}

function customRule(rule: DeclarativeRule, page: ParsedPage): DeclarativeRuleResult {
  const { $ } = page;
  const selector = rule.selector || '*';
  const elements = $(selector);

  return {
    ruleId: rule.id,
    description: rule.description,
    passed: elements.length > 0,
    message: elements.length > 0 ? rule.message.pass : rule.message.fail,
  };
}

const runners: Record<DeclarativeRule['type'], RuleRunner> = {
  'class-naming': classNaming,
  'dom-structure': domStructure,
  'css-property': cssProperty,
  'element-count': elementCount,
  'attribute-check': attributeCheck,
  'nesting-depth': nestingDepth,
  custom: customRule,
};

/**
 * Run a single declarative rule against a parsed page.
 */
export function runDeclarativeRule(
  rule: DeclarativeRule,
  page: ParsedPage,
): DeclarativeRuleResult {
  const runner = runners[rule.type];
  if (!runner) {
    return {
      ruleId: rule.id,
      description: rule.description,
      passed: false,
      message: `Unknown rule type: ${rule.type}`,
    };
  }

  try {
    return runner(rule, page);
  } catch (err) {
    return {
      ruleId: rule.id,
      description: rule.description,
      passed: false,
      message: `Error running rule: ${err instanceof Error ? err.message : 'Unknown error'}`,
    };
  }
}

/**
 * Run all declarative rules against a page and return scored results.
 */
export function evaluateDeclarative(
  url: string,
  rules: DeclarativeRule[],
  page: ParsedPage,
): { score: number; results: DeclarativeRuleResult[] } {
  const results = rules.map((rule) => runDeclarativeRule(rule, page));
  const passedCount = results.filter((r) => r.passed).length;
  const score = rules.length > 0 ? Math.round((passedCount / rules.length) * 100) : 0;
  return { score, results };
}
