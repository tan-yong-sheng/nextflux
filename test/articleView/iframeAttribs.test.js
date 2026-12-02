import test from "node:test";
import assert from "node:assert/strict";

const { mapIframeAttribs } =
  await import("../../src/components/ArticleView/components/iframeAttribs.js");

test("maps the lowercase feed attributes React would otherwise drop", () => {
  const mapped = mapIframeAttribs({
    allow: "fullscreen",
    frameborder: "0",
    scrolling: "no",
    tabindex: "0",
  });

  assert.equal(mapped.allow, "fullscreen");
  assert.equal(mapped.frameBorder, "0");
  assert.equal(mapped.scrolling, "no");
  assert.equal(mapped.tabIndex, "0");
});

test("keeps fullscreen for a boolean attribute written with a false value", () => {
  // An HTML boolean attribute is true whenever it is present, so the value the
  // feed wrote never turns it off.
  for (const value of ["", "false", "0", "true"]) {
    const mapped = mapIframeAttribs({ allowfullscreen: value });
    assert.equal(
      mapped.allowFullScreen,
      true,
      `value ${JSON.stringify(value)} should still allow fullscreen`,
    );
  }
});

test("drops the attributes that would let a feed embed act against the app", () => {
  const mapped = mapIframeAttribs({
    onload: "alert(1)",
    style: "position:fixed",
    srcset: "https://evil.test/a.png",
    referrerpolicy: "no-referrer",
  });

  assert.equal("onload" in mapped, false);
  assert.equal("style" in mapped, false);
  assert.equal("srcset" in mapped, false);
  assert.equal("referrerPolicy" in mapped, false);
});

test("drops srcdoc so a feed cannot bypass the same-origin src guard", () => {
  // srcdoc wins over src in the browser, so forwarding it would load a
  // document the Iframe component never origin-checked.
  const mapped = mapIframeAttribs({ srcdoc: "<p>inline</p>" });

  assert.equal("srcdoc" in mapped, false);
  assert.equal("srcDoc" in mapped, false);
});

test("forwards the safe global attributes", () => {
  const mapped = mapIframeAttribs({
    id: "player",
    role: "region",
    "aria-label": "Video player",
    "data-track": "article",
  });

  assert.equal(mapped.id, "player");
  assert.equal(mapped.role, "region");
  assert.equal(mapped["aria-label"], "Video player");
  assert.equal(mapped["data-track"], "article");
});

test("isEmbeddableIframeSrc allows remote http(s) embeds only", async () => {
  const { isEmbeddableIframeSrc } =
    await import("../../src/components/ArticleView/components/iframeAttribs.js");
  const page = "https://app.example.com/article/1";

  assert.equal(
    isEmbeddableIframeSrc("https://www.youtube-nocookie.com/embed/abc", page),
    true,
  );
  assert.equal(
    isEmbeddableIframeSrc("//player.bilibili.com/video/1", page),
    true,
  );
  // Same-origin frames could reach the app's DOM through the sandbox.
  assert.equal(isEmbeddableIframeSrc("/embed/player", page), false);
  assert.equal(isEmbeddableIframeSrc("https://app.example.com/x", page), false);
  // javascript: inherits the app's origin inside the sandbox.
  assert.equal(
    isEmbeddableIframeSrc("javascript:alert(document.cookie)", page),
    false,
  );
  assert.equal(isEmbeddableIframeSrc("data:text/html,<p>x</p>", page), false);
  assert.equal(isEmbeddableIframeSrc("file:///etc/passwd", page), false);
  assert.equal(isEmbeddableIframeSrc("not a url", page), false);
});
