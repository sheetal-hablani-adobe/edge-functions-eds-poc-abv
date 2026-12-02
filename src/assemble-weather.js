/*
 * GET /assembled-weather/<path> – an assembled page with the visitor's local weather in it.
 * Separate endpoint; /assembled and /weather are unchanged.
 *
 *   Browser → Adobe CDN (does not cache: the page is personal)
 *           → this function (runs on every request, stitches the parts)
 *               ├─ page, nav, footer  ← fetch cache, shared by every visitor, 5 min
 *               └─ weather            ← fetch cache per location (rounded coordinates), 5 min
 *           → Edge Delivery origin / api.open-meteo.com (only on a fetch-cache miss)
 *
 * The x-edge-fetch-ms header shows how long each part took – a few ms when it
 * came from the fetch cache, more when it was fetched from the origin.
 */

/// <reference types="@fastly/js-compute" />

import { CacheOverride } from "fastly:cache-override";
import { getGeolocationForIpAddress } from "fastly:geolocation";
import {
  isPagePath, prefixRootUrls, injectFragments, newestLastModified,
} from "./lib/assemble-html.js";
import {
  WEATHER_PREFIX, stripPrefix, searchWithoutIp, roundCoords, weatherText, injectWeather,
} from "./lib/weather-html.js";

// Same site code as /assembled (its header and footer read the <template> fragments)
const ORIGIN = "https://edge-assembly--bv-poc-dynamic-wknd--sheetal-hablani-adobe.aem.live";
const TTL = 300; // seconds, both fetch-cache entries

const timed = async (fn) => {
  const started = Date.now();
  const value = await fn();
  return [value, Date.now() - started];
};

// Fetch cache: keep the origin's reply TTL seconds inside the function, tagged for purging
const cachedFetch = (url, key, req) => fetch(url, {
  headers: { "Accept-Encoding": "identity", "User-Agent": req.headers.get("User-Agent") || "edge-assembly-weather" },
  cacheOverride: new CacheOverride("override", { ttl: TTL, surrogateKey: key }),
});

const readHtml = async (res) => {
  if (!res.ok) return null;
  const type = res.headers.get("content-type") || "";
  return type.includes("text/html") ? res.text() : null;
};

async function localWeather(ip) {
  const geo = ip ? getGeolocationForIpAddress(ip) : null;
  if (!geo || geo.latitude === undefined || geo.longitude === undefined) return { city: null, temperature: null };
  const [lat, lon] = roundCoords(geo.latitude, geo.longitude);
  try {
    const res = await fetch(`https://api.open-meteo.com/v1/forecast?current=temperature_2m&latitude=${lat}&longitude=${lon}`, {
      cacheOverride: new CacheOverride("override", { ttl: TTL, surrogateKey: "assembled-weather-forecast" }),
    });
    const data = res.ok ? await res.json() : null;
    return { city: geo.city, temperature: data?.current?.temperature_2m ?? null };
  } catch {
    return { city: geo.city, temperature: null };
  }
}

export function isAssembledWeatherPath(pathname) {
  return stripPrefix(pathname, WEATHER_PREFIX) !== null;
}

export async function assembleWeatherHandler(req, client) {
  const url = new URL(req.url);
  const path = stripPrefix(url.pathname, WEATHER_PREFIX);
  const target = `${ORIGIN}${path}${searchWithoutIp(url.searchParams)}`;

  // Assets and fragments: pass through (cached 5 min at the CDN, the same for everyone)
  if (!isPagePath(path)) {
    const res = await fetch(target, { headers: { "Accept-Encoding": "identity" }, cacheOverride: new CacheOverride("pass") });
    const headers = new Headers(res.headers);
    headers.delete("surrogate-control");
    headers.delete("content-length");
    if (res.ok) headers.set("Cache-Control", `public, max-age=${TTL}`);
    return new Response(res.body, { status: res.status, headers });
  }

  // cdn.yaml copies the visitor IP into ?ip= on the publish CDN; client.address elsewhere
  const ip = url.searchParams.get("ip") || client?.address;

  const [[pageRes, pageMs], [navRes, navMs], [footerRes, footerMs], [weather, weatherMs]] = await Promise.all([
    timed(() => cachedFetch(target, "assembled-weather-page", req)),
    timed(() => cachedFetch(`${ORIGIN}/nav.plain.html`, "assembled-weather-nav", req)),
    timed(() => cachedFetch(`${ORIGIN}/footer.plain.html`, "assembled-weather-footer", req)),
    timed(() => localWeather(ip)),
  ]);

  const page = await readHtml(pageRes);
  if (page === null) {
    const headers = new Headers(pageRes.headers);
    headers.delete("surrogate-control");
    headers.set("Cache-Control", "private, no-store");
    return new Response(pageRes.body, { status: pageRes.status, headers });
  }
  const [nav, footer] = await Promise.all([readHtml(navRes), readHtml(footerRes)]);

  const html = injectWeather(
    injectFragments(prefixRootUrls(page, WEATHER_PREFIX), {
      nav: nav === null ? null : prefixRootUrls(nav, WEATHER_PREFIX),
      footer: footer === null ? null : prefixRootUrls(footer, WEATHER_PREFIX),
    }),
    weatherText(weather),
  );

  const headers = new Headers(pageRes.headers);
  ["content-length", "content-encoding", "surrogate-control", "surrogate-key"].forEach((h) => headers.delete(h));
  headers.set("Content-Type", "text/html; charset=utf-8");
  // Personal page: neither the browser nor the CDN keeps it – the parts are cached inside the function
  headers.set("Cache-Control", "private, no-store");
  const lastModified = newestLastModified([pageRes, navRes, footerRes].map((r) => r.headers.get("last-modified")));
  if (lastModified) headers.set("Last-Modified", lastModified); else headers.delete("last-modified");
  headers.set("x-edge-assembled", "nav,footer,weather");
  headers.set("x-edge-fetch-ms", `page=${pageMs};nav=${navMs};footer=${footerMs};weather=${weatherMs}`);

  console.log(`assembled-weather ${path} for ${weather.city || "unknown"}: page ${pageMs} ms, weather ${weatherMs} ms`);
  return new Response(html, { status: 200, headers });
}
