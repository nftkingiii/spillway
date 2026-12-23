/** Plain text of a page or PDF, normalised so a quote can be compared character for character. */
export function normalise(s: string): string {
  return s
    .replace(/&#x27;|&#8217;|&#39;|&rsquo;|[\u2018\u2019]/g, "'")
    .replace(/&quot;|&#8220;|&#8221;|[\u201c\u201d]/g, '"')
    .replace(/&nbsp;|&#160;|\u00a0/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim();
}

export const htmlText = (html: string): string =>
  normalise(html.replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, " ").replace(/<\/(p|li|div|h\d|tr)>|<br\s*\/?>/gi, " ").replace(/<[^>]+>/g, ""));
