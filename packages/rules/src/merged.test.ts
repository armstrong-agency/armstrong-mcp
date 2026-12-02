import { describe, expect, it } from "vitest";
import { buildPageContext, builtinRules, evaluate, evaluateDeclarative, filterRules, parsePage } from "./index.js";

const bad = `<html><head><script src="a.js"></script></head><body>
<h1>One</h1><h1>Two</h1><h4>Skip</h4><img src="x.jpg"><a href="/x"></a><a href="/y">click here</a></body></html>`;
const good = `<html lang="en"><head><title>A good page title for testing</title>
<meta name="description" content="A description long enough to pass the meta description length check for this page.">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta property="og:title" content="t"><meta property="og:description" content="d"><meta property="og:image" content="https://e.com/i.png">
</head><body><h1>Main</h1><h2>Sub</h2><img src="x.jpg" alt="A thing"><a href="/pricing">See pricing</a></body></html>`;

const failed = (html: string) =>
  new Set(evaluate(builtinRules, buildPageContext("https://example.com", html)).results.filter((r) => !r.passed).map((r) => r.rule.id));

describe("merged rules package", () => {
  it("covers all four categories", () => {
    const cats = new Set(builtinRules.map((r) => r.category));
    for (const c of ["seo", "accessibility", "performance", "best-practices"]) expect(cats.has(c as never)).toBe(true);
    expect(filterRules(builtinRules, { categories: ["seo"] } as never).every((r) => r.category === "seo")).toBe(true);
  });

  it("flags known problems on a bad page", () => {
    const f = failed(bad);
    for (const id of ["seo-meta-title", "seo-single-h1", "a11y-img-alt", "a11y-heading-order", "bp-viewport-meta", "perf-render-blocking-scripts"]) {
      expect(f.has(id), id).toBe(true);
    }
  });

  it("passes those rules on a clean page", () => {
    const f = failed(good);
    for (const id of ["seo-meta-title", "seo-meta-description", "seo-single-h1", "seo-og-tags", "a11y-img-alt", "a11y-heading-order", "bp-viewport-meta"]) {
      expect(f.has(id), id).toBe(false);
    }
  });

  it("runs declarative rules from the old rules-engine", () => {
    const page = parsePage(good, "");
    const out = evaluateDeclarative("https://example.com", [
      { id: "has-h2", description: "h2", type: "element-count", selector: "h2", expected: 1, message: { pass: "ok", fail: "no" } },
      { id: "has-nav", description: "nav", type: "element-count", selector: "nav", expected: 1, message: { pass: "ok", fail: "no" } },
      { id: "dom", description: "img", type: "dom-structure", selector: "body img", message: { pass: "ok", fail: "no" } },
      { id: "attr", description: "alt", type: "attribute-check", selector: "img", expected: "A thing", message: { pass: "ok", fail: "no" } },
      { id: "bad", description: "bad", type: "nope" as never, message: { pass: "ok", fail: "no" } },
    ], page);
    expect(out.results.map((r: { passed: boolean }) => r.passed)).toEqual([true, false, true, true, false]);
    expect(out.score).toBe(60);
  });
});
