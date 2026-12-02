import { describe, it, expect } from 'vitest';
import { scanHtml, failedRules, textReport } from './scan';

const good = `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>A good page title for testing</title><meta name="description" content="A clear description of this page that is long enough to be useful in search results for people."></head><body><main><h1>Hello</h1><img src="a.png" alt="A" width="10" height="10"></main></body></html>`;

describe('scanHtml', () => {
  it('flags a bare page, worst first', () => {
    const r = scanHtml('https://example.com/', '<html><body><img src="a.png"></body></html>');
    const failed = failedRules(r);
    expect(failed.map((x) => x.rule.id)).toContain('seo-meta-title');
    expect(r.score).toBeLessThan(100);
    expect(failed[0].rule.severity).toBe('error');
  });

  it('scores a good page higher than a bare one', () => {
    expect(scanHtml('https://example.com/', good).score).toBeGreaterThan(
      scanHtml('https://example.com/', '<html></html>').score,
    );
  });

  it('writes a text report', () => {
    const t = textReport(scanHtml('https://example.com/', '<html></html>'));
    expect(t).toMatch(/^Site Scanner report for https:\/\/example.com\//);
    expect(t).toContain('[error]');
  });
});
