import { describe, expect, it } from "vitest";
import { afterEach, vi } from "vitest";
import { assertPublicHttpUrl, fetchPage } from "./fetcher.js";

describe("public scan URL validation", () => {
  it.each(["http://localhost/a", "http://127.0.0.1", "http://10.0.0.4", "http://192.168.1.1", "file:///etc/passwd"])("rejects %s", (url) => {
    expect(() => assertPublicHttpUrl(url)).toThrow();
  });
  it("accepts a public HTTPS URL", () => expect(assertPublicHttpUrl("https://www.anrok.com/").hostname).toBe("www.anrok.com"));
});

describe("fetchPage redirects", () => {
  afterEach(() => vi.unstubAllGlobals());
  it("refuses a redirect to a private host", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(null, { status: 302, headers: { location: "http://127.0.0.1/admin" } })));
    await expect(fetchPage("https://example.com/")).rejects.toThrow(/Private network/);
  });
  it("follows a public redirect", async () => {
    const f = vi.fn()
      .mockResolvedValueOnce(new Response(null, { status: 301, headers: { location: "/home" } }))
      .mockResolvedValueOnce(new Response("<html><title>Hi</title></html>", { status: 200 }));
    vi.stubGlobal("fetch", f);
    const page = await fetchPage("https://example.com/");
    expect(page.html).toContain("Hi");
    expect(f.mock.calls[1][0]).toBe("https://example.com/home");
  });
});
