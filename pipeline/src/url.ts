const TRACKING_PARAMS = new Set(["ref", "r", "s"]);

function cleanUrl(raw: string): URL {
  const u = new URL(raw);
  u.hostname = u.hostname.toLowerCase();
  u.protocol = "https:";
  u.hash = "";
  for (const key of [...u.searchParams.keys()]) {
    if (key.toLowerCase().startsWith("utm_") || TRACKING_PARAMS.has(key.toLowerCase())) {
      u.searchParams.delete(key);
    }
  }
  return u;
}

// FETCH-preserving: keeps www; used for URLs we fetch and for link strings.
export function normalizeUrl(raw: string): string {
  return cleanUrl(raw).toString().replace(/\/$/, "");
}

// Canonical host for identity/accounting: strips a leading www.
export function canonicalHost(raw: string): string {
  return cleanUrl(raw).hostname.replace(/^www\./, "");
}

// Accounting blog id.
export function blogIdFromUrl(raw: string): string {
  return canonicalHost(raw);
}

// Accounting post id: canonical host + path (no trailing slash).
export function postIdFromUrl(raw: string): string {
  const u = cleanUrl(raw);
  const host = u.hostname.replace(/^www\./, "");
  return (host + u.pathname).replace(/\/$/, "");
}

// FETCH homepage URL: preserves host (incl www).
export function homepageUrl(raw: string): string {
  return `https://${cleanUrl(raw).hostname}`;
}
