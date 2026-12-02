# Armstrong Site Scanner (Chrome extension)

Free, public, no account. Click the icon on any page and it runs the shared
`@armstrong/rules` checks (SEO, accessibility, performance, best practices) on that page,
right in the popup. Rule-based, no AI, no server: the page HTML never leaves the browser.
It uses the same rules as the MCP tools (AGENCY-227, AGENCY-228). One difference: it scans
the page as rendered (after scripts run), while the MCP tools fetch raw HTML, so scores can
differ on pages built by JavaScript.

Permissions: `activeTab` and `scripting` only (it reads the page you clicked it on).

```
cd ../../packages/rules && npm install   # the shared rules' own deps
cd ../../extensions/chrome && npm install
npm test        # vitest
npm run build   # -> dist/, load unpacked in chrome://extensions
```

Linear: AGENCY-229. The archived extension's extra tools (heading tree, image audit, link
checker, inspect mode) are in `armstrong-archive/armstrong-suite`, branch
`archive/round-one-2026-07-22`, if we want them back.
