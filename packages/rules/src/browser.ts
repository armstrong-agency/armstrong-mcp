// Browser-safe entry: everything except the network fetcher (used by the Chrome extension).
export { evaluate, filterRules } from './engine.js';
export { builtinRules } from './rules/index.js';
export { runDeclarativeRule, evaluateDeclarative } from './declarative.js';
export { parsePage, buildPageContext } from './parser.js';
export type * from './types.js';
