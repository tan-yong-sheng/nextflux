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
