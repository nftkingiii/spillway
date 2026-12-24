const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", ndash: "-", mdash: "-", hellip: "...", rsquo: "'", lsquo: "'", ldquo: '"', rdquo: '"', ge: "\u2265", le: "\u2264", times: "\u00d7", plusmn: "\u00b1" };

export const decode = (s: string): string =>
  s.replace(/&(#x?[0-9a-f]+|\w+);/gi, (all, e: string) => {
    if (e[0] === "#") {
      const n = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : Number(e.slice(1));
      return n > 0 && n < 0x110000 ? String.fromCodePoint(n) : all;
    }
    return ENTITIES[e.toLowerCase()] ?? all;
  });

/** Markup to plain text. Section headings are kept as "Heading:" so conclusions can be found. */
export function plain(markup: string): string {
  return decode(decode(markup))
    .replace(/<(h\d|title|jats:title)\b[^>]*>\s*([^<]*?)\s*:?\s*<\/\1>/gi, " $2: ")
    .replace(/<\/?(p|sec|jats:p|jats:sec|br|li|div)\b[^>]*>/gi, " ")
    .replace(/<\/?[a-z][^<>]*>/gi, "")
    .replace(/[\u2009\u200a\u202f\u00a0]/g, " ")
    .replace(/(\d)\u00b7(\d)/g, "$1.$2")
    .replace(/\s+/g, " ")
    .trim();
}

const ABBREVIATION = /\b(vs|e\.g|i\.e|et al|approx|Dr|Fig|No|St|Mr|Mrs|Prof|ca|cf|U\.S|U\.K|resp|Inc|Ltd|[A-Z])\.$/;

export function sentences(text: string): string[] {
  const out: string[] = [];
  let held = "";
  for (const part of text.split(/(?<=[.!?]["')\]]?)\s+(?=["'(\[]?[A-Z0-9])/)) {
    held = held ? `${held} ${part}` : part;
    if (ABBREVIATION.test(held)) continue;
    out.push(held.trim());
    held = "";
  }
  if (held) out.push(held.trim());
  return out.filter(Boolean);
}

export function clip(s: string, max: number): string {
  if (s.length <= max) return s;
  const cut = s.slice(0, max - 1);
  const space = cut.lastIndexOf(" ");
  return `${(space > max * 0.6 ? cut.slice(0, space) : cut).replace(/[\s,;:(]+$/, "")}\u2026`;
}

export const STOP = new Set(("found find finds go goes going went gone become becomes became happen happens happened occur occurs occurred relate relates related a about above after again against all also am among an and any are as at be because been before being below between both but by can cannot could did do does doing down during each either few for from further had has have having he her here hers him his how however i if in into is it its just may me might more most must my no nor not of off on once only or other our out over own same shall she should so some such than that the their theirs them then there these they this those through to too under until up upon us very was we were what when where whether which while who whom why will with within without would you your " +
  "say says said tell give gives please summarise summarize summary synthesise synthesize synthesis overview review reviews explain describe discuss analyse analyze assess evaluate investigate compare comparison compared contrast across multiple several various different latest recent recently current currently new newest today modern research researchers study studies evidence literature findings finding paper papers article articles source sources scientific science scholarly academic peer reviewed published publication data known know state art field topic question answer combine combined key main major overall really actually good bad better best worse worst much many does effect effects affect affects affecting impact impacts influence influences role roles relationship association associated link linked links cause causes causing lead leads help helps reduce reduces reducing increase increases increasing improve improves improving lower lowers raise raises prevent prevents benefit benefits harm harms harmful beneficial risk risks safe safety effective effectiveness efficacy versus vs regarding concerning around show shows suggest suggests indicate indicates consensus think experts expert people person humans human make makes made use used using get like work works").split(" "));

export const words = (s: string): string[] => s.toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").match(/[a-z0-9]+(?:['-][a-z0-9]+)*/g) ?? [];

export const contentWords = (s: string): string[] => [...new Set(words(s).map((w) => w.replace(/'s$/, "")).filter((w) => w.length > 1 && !STOP.has(w) && !/^(19|20)\d\d$/.test(w)))];

/** A crude stem, enough for plurals and the commonest endings to match. */
export const stem = (w: string): string => {
  if (w.length <= 3) return w;
  return w
    .replace(/ies$/, "y")
    .replace(/(ss|us|is)$/, "$1\u0000")
    .replace(/(ches|shes|sses|xes)$/, (m) => m.slice(0, -2))
    .replace(/s$/, "")
    .replace(/\u0000$/, "")
    .replace(/(?<=\w{4})(ing|ed)$/, "")
    .replace(/(?<=\w{4})e$/, "");
};

export const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** British and American spellings of the same word: diarrhoea, paediatric, tumour, anaemia. */
const spellings = (w: string) => w.replace(/rrho?e/, "rrho?e").replace(/^pa?ed/, "pa?ed").replace(/a?emi(?=a|c)/, "a?emi").replace(/(?<=(tum|behavi|col|lab|fav|neighb))ou?r/, "ou?r");

/** Matches a phrase at word starts, so "vaccin" finds "vaccination" and "work" does not find "network". */
export function phrase(p: string): RegExp {
  const parts = words(p).map((word) => {
    const w = word.replace(/'s$/, "").replace(/^children$/, "child");
    if (w.length <= 3) return `${escape(w)}(?:s|es)?\\b`;
    const s = stem(w);
    return `${spellings(escape(s.endsWith("y") ? s.slice(0, -1) : s))}${s.endsWith("y") ? "(?:y|ie)" : ""}[a-z]{0,${s.length < 4 ? 2 : s.length < 5 ? 4 : 6}}\\b`;
  });
  return new RegExp(`\\b${parts.join("[\\s\\-]+(?:of\\s+|the\\s+)?")}`, "i");
}
