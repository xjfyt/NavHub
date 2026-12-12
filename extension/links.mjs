function parse(raw) {
  if (typeof raw !== "string" || !/^https?:\/\//i.test(raw.trim())) return null;
  try {
    const url = new URL(raw);
    if (
      url.protocol === "https:" ||
      (url.protocol === "http:" &&
        ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname))
    )
      return url;
  } catch {
    /* malformed */
  }
  return null;
}

export function home(raw) {
  const url = parse(raw);
  if (
    !url ||
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    url.href.length > 2048
  )
    return null;
  // Remove even empty delimiters so the draft fragment always starts at '#'.
  return url.origin + url.pathname;
}

export function bookmark(raw) {
  const url = parse(raw);
  if (!url) return null;
  const cleaned = url.origin + url.pathname;
  return cleaned.length <= 2048 ? cleaned : null;
}

export function destination(base, raw) {
  const start = home(base),
    link = bookmark(raw);
  return start && link ? start + "#navhub-add=" + link : null;
}
