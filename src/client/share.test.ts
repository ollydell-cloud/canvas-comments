import { describe, expect, it } from "vitest";
import { embedCode } from "./Share.js";

describe("embedCode", () => {
  it("frames the canvas's address, titled with its name", () => {
    expect(embedCode("https://example.com/c/abc", "Launch review")).toBe(
      '<iframe src="https://example.com/c/abc" title="Launch review · Canvas Comments" width="960" height="600" style="border:0;max-width:100%" allow="fullscreen; clipboard-write" loading="lazy"></iframe>',
    );
  });

  it("escapes the name, so it can't end the attribute or add markup", () => {
    const code = embedCode("https://example.com/c/abc", `"Q&A" <b>`);
    expect(code).toContain('title="&quot;Q&amp;A&quot; &lt;b> · Canvas Comments"');
    expect(code.match(/</g)).toHaveLength(2); // only the iframe's own tags
  });
});
