/*
 * Pure helpers for the /assembled-weather route. No fastly:* imports, so mocha can test them.
 */

export const WEATHER_PREFIX = "/assembled-weather";

/**
 * Maps <prefix>/<path> to the origin path (<prefix> → /); null outside the prefix.
 * @param {string} pathname
 * @param {string} prefix
 */
export function stripPrefix(pathname, prefix = WEATHER_PREFIX) {
  if (pathname === prefix) return "/";
  if (!pathname.startsWith(`${prefix}/`)) return null;
  return pathname.slice(prefix.length) || "/";
}

/**
 * The query string without the visitor-IP parameter added by cdn.yaml, so the
 * origin URL (and its cache entry) is the same for every visitor.
 * @param {URLSearchParams} params
 */
export function searchWithoutIp(params) {
  const copy = new URLSearchParams(params);
  copy.delete("ip");
  const s = copy.toString();
  return s ? `?${s}` : "";
}

/**
 * Coordinates rounded to 1 decimal (about 11 km), so nearby visitors share one
 * cached weather reply in the fetch cache.
 * @param {number} lat
 * @param {number} lon
 */
export function roundCoords(lat, lon) {
  return [Math.round(lat * 10) / 10, Math.round(lon * 10) / 10];
}

const escapeHtml = (s) => String(s)
  .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/**
 * The weather line shown at the top of the page.
 * @param {{ city?: string, temperature?: number|null }} w
 */
export function weatherText({ city, temperature }) {
  const place = city ? city.replace(/\b\w/g, (c) => c.toUpperCase()) : "your location";
  if (temperature === null || temperature === undefined) return `Local weather for ${place} is not available right now.`;
  return `Local weather from the edge: ${place} · ${temperature}°C (weather data by Open-Meteo.com)`;
}

/**
 * Puts the weather line into the page as the first section of <main>
 * (a plain paragraph – Edge Delivery decorates it as default content).
 * @param {string} html
 * @param {string} text
 */
export function injectWeather(html, text) {
  return html.replace(/<main([^>]*)>/i, (m, attrs) => `<main${attrs}><div><p>${escapeHtml(text)}</p></div>`);
}
