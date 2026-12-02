# @armstrong/rules

One shared, rule-based (no AI) page checker: SEO, accessibility, performance and best-practice rules, plus declarative rules (element counts, class naming, CSS properties, attributes, nesting depth).

Merged from `armstrong-archive/armstrong-suite`:
- `packages/evaluator` (main) — base, kept its safer fetcher (blocks private-network URLs, 5 MB limit, max 20 stylesheets).
- `packages/rules-engine` (branch `archive/round-one-2026-07-22`) — added `declarative.ts` and its types.

Fixed while merging: a page with no `<title>` used the URL as its title, so `seo-meta-title` never fired.

```ts
import { fetchPage, buildPageContext, evaluate, builtinRules } from '@armstrong/rules';
const page = await fetchPage('https://example.com');
const result = evaluate(builtinRules, buildPageContext(page.url, page.html));
```

`npm install && npm test` (vitest), `npm run typecheck`, `npm run build`.
