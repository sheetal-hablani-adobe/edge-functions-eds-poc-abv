/*
 * GET /assembled/<path> – runtime page assembly at the edge.
 * Based on Adobe's edge-delivery-transformer example (aem-edge-functions-examples).
 *
 *   Browser → Adobe CDN (caches the assembled page, 5 min)
 *           → this function (assembles; caches nothing itself)
 *           → Edge Delivery origin: the page, /nav.plain.html, /footer.plain.html
 *
 * Pages: page + nav + footer are fetched in parallel, the fragments go into
 * <header> / <footer> as <template data-edge-fragment>, root-relative URLs are
 * prefixed with /assembled, Surrogate-Keys are merged and Last-Modified is the newest.
 * Everything else under /assembled (scripts, styles, blocks, images, fragments)
 * is passed through to the origin, so the page works on this host.
 */

/// <reference types="@fastly/js-compute" />

import { CacheOverride } from "fastly:cache-override";
import {
  PREFIX, toOriginPath, isPagePath, prefixRootUrls, injectFragments,
  mergeSurrogateKeys, newestLastModified,
} from "./lib/assemble-html.js";

// Code from the edge-assembly branch (it reads the <template> fragments); content from main.
const ORIGIN = "https://edge-assembly--bv-poc-dynamic-wknd--sheetal-hablani-adobe.aem.live";
const CDN_TTL = 300; // seconds the Adobe CDN keeps an assembled page

// Headers that make Edge Delivery return its Surrogate-Key values (as for a BYO CDN)
const ORIGIN_HEADERS = {
  "X-BYO-CDN-Type": "fastly",
  "X-Push-Invalidation": "enabled",
  "Accept-Encoding": "identity",
};

// The function never caches its own fetches: only the CDN in front caches,
// so one purge (by Surrogate-Key) clears the assembled page.
const originFetch = (url, req) => fetch(url, {
  headers: { ...ORIGIN_HEADERS, "User-Agent": req.headers.get("User-Agent") || "edge-assembly" },
  cacheOverride: new CacheOverride("pass"),
});

const readHtml = async (res) => {
  if (!res.ok) return null;
  const type = res.headers.get("content-type") || "";
  return type.includes("text/html") ? res.text() : null;
};

export function isAssembledPath(pathname) {
  return toOriginPath(pathname) !== null;
}

export async function assembleHandler(req) {
  const url = new URL(req.url);
  const path = toOriginPath(url.pathname);
  const target = `${ORIGIN}${path}${url.search}`;

  // Assets and fragments: pass through so the page's CSS, JS and images load on this host
  if (!isPagePath(path)) {
    const res = await originFetch(target, req);
    const headers = new Headers(res.headers);
    headers.delete("surrogate-control");
    headers.delete("content-length");
    if (res.ok) headers.set("Cache-Control", `public, max-age=${CDN_TTL}`);
    return new Response(res.body, { status: res.status, headers });
  }

  const [pageRes, navRes, footerRes] = await Promise.all([
    originFetch(target, req),
    originFetch(`${ORIGIN}/nav.plain.html`, req),
    originFetch(`${ORIGIN}/footer.plain.html`, req),
  ]);
  const page = await readHtml(pageRes);
  if (page === null) {
    // 404 or not HTML: return the origin's reply as it is, not cached for long
    const headers = new Headers(pageRes.headers);
    headers.delete("surrogate-control");
    headers.set("Cache-Control", "public, max-age=0, s-maxage=60");
    return new Response(pageRes.body, { status: pageRes.status, headers });
  }
  const [nav, footer] = await Promise.all([readHtml(navRes), readHtml(footerRes)]);

  const html = injectFragments(prefixRootUrls(page), {
    nav: nav === null ? null : prefixRootUrls(nav),
    footer: footer === null ? null : prefixRootUrls(footer),
  });

  const headers = new Headers(pageRes.headers);
  ["content-length", "content-encoding", "surrogate-control"].forEach((h) => headers.delete(h));
  headers.set("Content-Type", "text/html; charset=utf-8");
  // Browser: always ask the CDN again · CDN: keep the assembled page 5 min
  headers.set("Cache-Control", `public, max-age=0, s-maxage=${CDN_TTL}`);
  headers.set("Surrogate-Key", mergeSurrogateKeys(
    [pageRes, navRes, footerRes].map((r) => r.headers.get("surrogate-key")),
    ["assembled", `assembled${path === "/" ? "-home" : path.replace(/[^a-z0-9]+/gi, "-")}`],
  ));
  const lastModified = newestLastModified([pageRes, navRes, footerRes].map((r) => r.headers.get("last-modified")));
  if (lastModified) headers.set("Last-Modified", lastModified); else headers.delete("last-modified");
  headers.set("x-edge-assembled", [nav !== null && "nav", footer !== null && "footer"].filter(Boolean).join(",") || "none");

  console.log(`assembled ${PREFIX}${path === "/" ? "" : path}: page ${pageRes.status}, nav ${navRes.status}, footer ${footerRes.status}`);
  return new Response(html, { status: 200, headers });
}
