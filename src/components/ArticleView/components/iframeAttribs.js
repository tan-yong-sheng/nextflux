// Feed HTML uses lowercase attribute names; React only accepts the camelCase
// spelling and silently drops the rest (frameborder, allowfullscreen, ...).
// `srcdoc` is deliberately absent: it takes precedence over `src` in the
// browser, so allowing it would let a feed load a document the same-origin
// guard never inspected (the guard only reads `src`). Real embeds use `src`.
const ATTR_MAP = {
  allow: "allow",
  allowfullscreen: "allowFullScreen",
  class: "className",
  dir: "dir",
  frameborder: "frameBorder",
  height: "height",
  id: "id",
  lang: "lang",
  loading: "loading",
  name: "name",
  role: "role",
  sandbox: "sandbox",
  scrolling: "scrolling",
  tabindex: "tabIndex",
  title: "title",
  width: "width",
};

// HTML boolean attributes: presence means true. React drops a falsy value, so
// `allowfullscreen=""` would otherwise lose fullscreen entirely. The attribute
// is true whenever it is present, whatever the feed wrote as its value.
const BOOLEAN_ATTRS = new Set(["allowfullscreen"]);

// aria-*/data-* are safe to forward; every other unmapped attribute (on*,
// style, srcset, referrerpolicy, ...) stays dropped.
const SAFE_PASSTHROUGH = /^(?:aria|data)-/;

/**
 * Translate a feed iframe's attributes into React props.
 *
 * Only the allowlisted keys survive, plus the aria and data attributes.
 * Everything else (event handlers, style, srcset, ...) is dropped so a remote
 * embed cannot act against the page that hosts it.
 */
export function mapIframeAttribs(attribs) {
  const mapped = {};
  for (const [key, value] of Object.entries(attribs || {})) {
    const lower = key.toLowerCase();
    const target = ATTR_MAP[lower];
    if (target) {
      mapped[target] = BOOLEAN_ATTRS.has(lower) ? true : value;
    } else if (SAFE_PASSTHROUGH.test(lower)) {
      mapped[lower] = value;
    }
  }
  return mapped;
}

/**
 * Whether a feed iframe `src` may be embedded at all.
 *
 * Only remote http(s) URLs are allowed:
 * - a same-origin frame could reach this app's DOM through the sandbox
 *   (allow-same-origin + allow-scripts);
 * - javascript:/data:/file: URLs either inherit this app's origin inside the
 *   sandbox or are not real embeds.
 *
 * @param {string} src - the iframe src from the feed
 * @param {string} [pageUrl] - the page URL used as the base for relative srcs
 * @returns {boolean}
 */
export function isEmbeddableIframeSrc(src, pageUrl = window.location.href) {
  try {
    const parsed = new URL(src, pageUrl);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
      return false;
    }
    return parsed.origin !== new URL(pageUrl).origin;
  } catch {
    return false;
  }
}
