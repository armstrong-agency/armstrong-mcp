export type RuleSeverity = 'error' | 'warning' | 'info';

export type RuleCategory =
  | 'accessibility'
  | 'performance'
  | 'seo'
  | 'code-quality'
  | 'best-practices'
  | 'publish-readiness';

export interface RuleDefinition {
  id: string;
  name: string;
  description: string;
  category: RuleCategory;
  severity: RuleSeverity;
  /** Tags for filtering (e.g., "html", "css", "js", "webflow") */
  tags: string[];
  /** The check function — receives page context, returns violations */
  check: (context: PageContext) => RuleViolation[];
}

// ─── Page Context (input to function-based rules) ──────

export interface PageContext {
  url: string;
  title: string;
  /** Full HTML of the page (for static analysis) */
  html: string;
  /** Parsed DOM elements — simplified for cross-env compat */
  elements: PageElement[];
  /** External scripts */
  scripts: ScriptInfo[];
  /** External and inline styles */
  styles: StyleInfo[];
  /** Meta tags */
  meta: Record<string, string>;
  /** Webflow-specific context */
  webflow: {
    isWebflow: boolean;
    siteId?: string;
    pageId?: string;
    publishedAt?: string;
  };
}

export interface PageElement {
  tag: string;
  id?: string;
  classes: string[];
  attributes: Record<string, string>;
  textContent?: string;
  /** Depth in DOM tree */
  depth: number;
  /** Child count */
  childCount: number;
}

export interface ScriptInfo {
  src?: string;
  inline?: string;
  async: boolean;
  defer: boolean;
  type?: string;
  location: 'head' | 'body';
}

export interface StyleInfo {
  href?: string;
  inline?: string;
  media?: string;
}

// ─── Function-based rule results ────────────────────────

export interface RuleViolation {
  ruleId: string;
  severity: RuleSeverity;
  message: string;
  /** CSS selector or description of the violating element */
  target?: string;
  /** Suggested fix */
  suggestion?: string;
}

export interface EvaluationResult {
  url: string;
  timestamp: string;
  duration: number; // ms
  score: number; // 0-100
  results: RuleResult[];
  summary: {
    errors: number;
    warnings: number;
    info: number;
    passed: number;
    total: number;
  };
}

export interface RuleResult {
  rule: {
    id: string;
    name: string;
    category: RuleCategory;
    severity: RuleSeverity;
  };
  passed: boolean;
  violations: RuleViolation[];
}

// ═══════════════════════════════════════════════════════════
// Bulwark's declarative rules (curriculum evaluations)
// ═══════════════════════════════════════════════════════════

export interface DeclarativeRule {
  id: string;
  description: string;
  type:
    | 'class-naming'
    | 'dom-structure'
    | 'css-property'
    | 'element-count'
    | 'attribute-check'
    | 'nesting-depth'
    | 'custom';
  selector?: string;
  expected?: string | number | boolean | string[];
  pattern?: string;
  message: {
    pass: string;
    fail: string;
  };
}

export interface DeclarativeRuleResult {
  ruleId: string;
  description: string;
  passed: boolean;
  message: string;
  details?: string;
}
