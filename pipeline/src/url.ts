const TRACKING_PARAMS = new Set(["ref", "r", "s"]);

export function normalizeUrl(raw: string): string {
  const u = new URL(raw);
  u.hostname = u.hostname.toLowerCase().replace(/^www\./, "");
  u.protocol = "https:";
  u.hash = "";
  for (const key of [...u.searchParams.keys()]) {
    if (key.toLowerCase().startsWith("utm_") || TRACKING_PARAMS.has(key.toLowerCase())) {
      u.searchParams.delete(key);
    }
  }
  let out = u.toString();
  out = out.replace(/\/$/, "");
  return out;
}

export function blogIdFromUrl(raw: string): string {
  return new URL(normalizeUrl(raw)).hostname;
}

export function postIdFromUrl(raw: string): string {
  const u = new URL(normalizeUrl(raw));
  return (u.hostname + u.pathname).replace(/\/$/, "");
}

export function homepageUrl(raw: string): string {
  return `https://${blogIdFromUrl(raw)}`;
}
