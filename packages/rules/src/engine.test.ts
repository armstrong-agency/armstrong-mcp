import { describe, expect, it } from "vitest";
import { buildPageContext, builtinRules, evaluate } from "./index.js";

describe("Sentinel evaluator", () => {
  it("keeps an empty ruleset healthy", () => {
    const context = buildPageContext("https://example.com", "<html><title>Example</title></html>");
    expect(evaluate([], context).score).toBe(100);
  });

  it("reports deterministic findings for an incomplete document", () => {
    const context = buildPageContext(
      "https://example.com",
      "<html><head><title>Example</title></head><body><img src='hero.jpg'></body></html>",
    );
    const result = evaluate(builtinRules, context);
    expect(result.summary.total).toBe(builtinRules.length);
    expect(result.summary.errors + result.summary.warnings + result.summary.info).toBeGreaterThan(0);
  });
});
