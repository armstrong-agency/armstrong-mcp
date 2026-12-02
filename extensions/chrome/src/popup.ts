import { scanHtml, failedRules, textReport } from './scan';
import type { EvaluationResult } from '@armstrong/rules';

const app = document.getElementById('app')!;

function esc(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}

function render(result: EvaluationResult): void {
  const { summary } = result;
  const failed = failedRules(result);
  app.innerHTML = `
    <div class="score"><b>${result.score}</b><div>
      <div class="muted url">${esc(result.url)}</div>
      <span class="pill error">${summary.errors} errors</span>
      <span class="pill warning">${summary.warnings} warnings</span>
      <span class="pill info">${summary.info} notes</span>
      <span class="pill pass">${summary.passed}/${summary.total} passed</span>
    </div></div>
    ${failed.length === 0 ? '<p>No issues found.</p>' : failed.map((r) => `
      <details>
        <summary><span class="pill ${r.rule.severity}">${r.rule.severity}</span>${esc(r.rule.name)} <span class="muted">(${esc(r.rule.category)})</span></summary>
        <ul>${r.violations.slice(0, 20).map((v) => `<li>${esc(v.message)}${v.target ? ` <code>${esc(v.target)}</code>` : ''}${v.suggestion ? `<div class="fix">Fix: ${esc(v.suggestion)}</div>` : ''}</li>`).join('')}${r.violations.length > 20 ? `<li class="muted">…and ${r.violations.length - 20} more (all in Copy report)</li>` : ''}</ul>
      </details>`).join('')}
    <button id="copy">Copy report</button>`;
  const btn = document.getElementById('copy')!;
  btn.addEventListener('click', () => {
    void navigator.clipboard.writeText(textReport(result)).then(() => { btn.textContent = 'Copied'; });
  });
}

async function main(): Promise<void> {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id || !tab.url || !/^https?:/.test(tab.url)) {
    app.innerHTML = '<p class="muted">Open a web page (http or https) and click the icon again.</p>';
    return;
  }
  const [res] = await chrome.scripting.executeScript({
    target: { tabId: tab.id },
    func: () => {
      const d = document.doctype;
      const doctype = d ? `<!DOCTYPE ${d.name}${d.publicId ? ` PUBLIC "${d.publicId}"` : ''}${d.systemId ? ` "${d.systemId}"` : ''}>` : '';
      return doctype + document.documentElement.outerHTML;
    },
  });
  render(scanHtml(tab.url, String(res?.result ?? '')));
}

main().catch((err: unknown) => {
  app.innerHTML = `<p>Could not scan this page: ${esc(String(err))}</p>`;
});
