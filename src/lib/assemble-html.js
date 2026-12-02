/*
 * Pure helpers for the /assembled route (runtime page assembly at the edge).
 * No fastly:* imports here, so the mocha tests can load this file in Node.
 */

export const PREFIX = "/assembled";

/**
 * Maps /assembled/<path> to the Edge Delivery path (/assembled → /).
 * Returns null for paths outside the prefix.
 * @param {string} pathname
 */
export function toOriginPath(pathname) {
  if (pathname === PREFIX) return "/";
  if (!pathname.startsWith(`${PREFIX}/`)) return null;
  return pathname.slice(PREFIX.length) || "/";
}

/**
 * A page is a trailing-slash path, an extensionless path or a .html file –
 * not a fragment (.plain.html) and not an asset (.js, .css, .png …).
 * @param {string} path origin path, e.g. "/edge-demo"
 */
export function isPagePath(path) {
  if (path.endsWith(".plain.html")) return false;
  if (path.endsWith("/") || path.endsWith(".html")) return true;
  const last = path.split("/").pop();
  return !last.includes(".");
}

/**
 * Prefixes root-relative URLs in src / href / action / poster attributes with the
 * mount path, so scripts, styles, blocks and site links keep going through
 * /assembled. Protocol-relative (//) and absolute URLs are left alone.
 * @param {string} html
 * @param {string} prefix
 */
export function prefixRootUrls(html, prefix = PREFIX) {
  return html.replace(
    /(\s(?:src|href|action|poster)=)(["'])\/(?!\/)/gi,
    (m, attr, quote) => `${attr}${quote}${prefix}/`,
  );
}

/**
 * Puts the nav and footer fragments into the page as inert <template> elements
 * inside <header> and <footer>. The site's header and footer blocks read them
 * instead of fetching /nav.plain.html and /footer.plain.html.
 * @param {string} html the page
 * @param {{ nav?: string|null, footer?: string|null }} fragments
 */
export function injectFragments(html, { nav = null, footer = null } = {}) {
  let out = html;
  if (nav != null) {
    out = out.replace(/<header([^>]*)>/i, (m, attrs) => `<header${attrs}><template data-edge-fragment="nav">${nav}</template>`);
  }
  if (footer != null) {
    out = out.replace(/<footer([^>]*)>/i, (m, attrs) => `<footer${attrs}><template data-edge-fragment="footer">${footer}</template>`);
  }
  return out;
}

/**
 * Union of the Surrogate-Key values (space-separated) plus our own keys.
 * Purging any of them purges the assembled page at the CDN.
 * @param {(string|null|undefined)[]} values
 * @param {string[]} own
 */
export function mergeSurrogateKeys(values, own = []) {
  const keys = new Set();
  [...values, own.join(" ")].forEach((value) => {
    (value || "").trim().split(/\s+/).filter(Boolean).forEach((k) => keys.add(k));
  });
  return [...keys].join(" ");
}

/**
 * The newest valid Last-Modified value, or null when none is valid.
 * @param {(string|null|undefined)[]} values
 */
export function newestLastModified(values) {
  const times = values.map((v) => Date.parse(v ?? "")).filter(Number.isFinite);
  return times.length ? new Date(Math.max(...times)).toUTCString() : null;
}
