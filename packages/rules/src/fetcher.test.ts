import { describe, expect, it } from "vitest";
import { assertPublicHttpUrl } from "./fetcher.js";

describe("public scan URL validation", () => {
  it.each(["http://localhost/a", "http://127.0.0.1", "http://10.0.0.4", "http://192.168.1.1", "file:///etc/passwd"])("rejects %s", (url) => {
    expect(() => assertPublicHttpUrl(url)).toThrow();
  });
  it("accepts a public HTTPS URL", () => expect(assertPublicHttpUrl("https://www.anrok.com/").hostname).toBe("www.anrok.com"));
});
