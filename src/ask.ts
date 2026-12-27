/** What a spending-shift question asks for beyond the incident itself: its date, and the things no record can answer. */

const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
const MONTH = "(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\\.?";
const DATE = [
  "(\\d{4})-(\\d{2})-(\\d{2})",
  `(\\d{1,2})(?:st|nd|rd|th)?(?:\\s+of)?\\s+${MONTH}(?:,?\\s+(\\d{4}))?`,
  `${MONTH}\\s+(\\d{1,2})(?:st|nd|rd|th)?\\b(?:,?\\s+(\\d{4}))?`,
  "(\\d{1,2})/(\\d{1,2})/(\\d{4})",
  `${MONTH}\\s+(\\d{4})`,
].join("|");
const AS_OF = new RegExp(`\\b(?:as (?:of|at)|up (?:to|until)|until|by|known (?:on|at|by))\\s+(?:the\\s+)?(?:${DATE})\\b`, "i");
const SINCE = new RegExp(`\\bsince\\s+(?:the\\s+)?(?:${DATE})\\b`, "i");

const iso = (y: number, m: number, d: number): string | null => {
  const t = new Date(Date.UTC(y, m - 1, d));
  return t.getUTCMonth() === m - 1 && t.getUTCDate() === d ? t.toISOString().slice(0, 10) : null;
};

function dateIn(pattern: RegExp, text: string, today: string): { date: string; text: string } | null {
  const m = pattern.exec(text);
  if (!m) return null;
  const month = (s: string) => MONTHS.findIndex((x) => x.startsWith(s.toLowerCase().slice(0, 3))) + 1;
  // with no year, the latest such day that is not in the future
  const dated = (mo: number, d: number, y?: string) => {
    if (y) return iso(+y, mo, d);
    const now = +today.slice(0, 4);
    const here = iso(now, mo, d);
    return here && here <= today ? here : iso(now - 1, mo, d);
  };
  const date = m[1] ? iso(+m[1], +m[2]!, +m[3]!)
    : m[4] ? dated(month(m[5]!), +m[4], m[6])
    : m[7] ? dated(month(m[7]), +m[8]!, m[9])
    : m[10] ? iso(+m[12]!, +m[11]!, +m[10]) // day first, as in Australia
    : new Date(Date.UTC(+m[14]!, month(m[13]!), 0)).toISOString().slice(0, 10); // a month alone is read to its end
  return date ? { date, text: m[0] } : null;
}

/** "as of 2026-12-14", "as of 14 December 2026", "by December 14", "as at 14/12/2026". */
export const writtenAsOf = (text: string, today: string) => dateIn(AS_OF, text, today);
export const writtenSince = (text: string, today: string) => dateIn(SINCE, text, today);

export const asksRecovery = (q: string) => /\b(recover(ed|ing|y|s)?|back (online|to normal|up)|restored?|still (down|offline))\b/i.test(q);
export const asksWhoWasHit = (q: string) => /\b(which|what|who|list|how many)\b.*\b(exposed|affected|hit|caught|breached|impacted)\b/i.test(q);
export const asksSharePrice = (q: string) => /\b(share prices?|stocks?|stock prices?|shares|financial markets?|stock market)\b/i.test(q);
const asksSpending = (q: string) => /\b(spend\w*|sales|revenue|customers?|shoppers?|demand)\b/i.test(q);

/** The question without what it says to leave out: "not analyst estimates" and "do not forecast" ask for neither. */
const wantedOnly = (q: string) => q.replace(/\b(not|don['’]t|never|without|excluding|exclude|rather than|instead of|separately from|leave out|ignor(e|ing))\b[^.?!;]*/gi, "");

/** What the question asks for that the records cannot give, said before the figures; `limit` is the most the label can be. */
export function caveats(text: string, business: string): { notes: string[]; limit: number } {
  const question = wantedOnly(text);
  const notes: string[] = [];
  let limit = 1;
  const add = (note: string, most: number) => {
    notes.push(note);
    limit = Math.min(limit, most);
  };
  if (asksSharePrice(question)) add("Share prices and markets are not in these records.", asksSpending(question) ? 1 : 0);
  if (/\b(will|forecast\w*|predict\w*|projection|worst[- ]case|best[- ]case|going to|next (week|month|quarter|year)|if\b.*\b(lasts?|continues?|persists?))\b/i.test(question))
    add("No forecast is made here; any outlook below belongs to the person named beside it.", 0.4);
  if (/\b(what|which|how (much|large|big))\b.*\b(share|proportion|percentage|fraction|per ?cent) of\b|\bmarket share\b/i.test(question))
    add(`No source read here splits ${business}'s lost sales between competitors or gives a change in market share.`, 0.4);
  if (/\b(all|entirely|solely|every dollar|100%|purely)\b.*\b(from|taken|because|due|went)\b/i.test(question))
    add(`No source read here shows that all of a competitor's gain came from ${business}.`, 0.4);
  return { notes, limit };
}

const SAID = "(?:say|says|said|report(?:s|ed)?|publish(?:es|ed)?|disclos(?:e|es|ed)|announc(?:e|es|ed)|confirm(?:s|ed)?|estimat(?:e|es|ed)|stat(?:e|es|ed)|admit(?:s|ted)?|reveal(?:s|ed)?|releas(?:e|es|ed)|put)";
const FIGURE = "(?:loss(?:es)?|sales|figures?|numbers?|estimates?|gains?|costs?|revenue)";

/**
 * The companies whose own published figures are all the question asks for ("What has Woolworths itself published?",
 * "Coles' own estimate"); empty when it also asks about anyone else. `first` is the business the incident happened to.
 */
export function asksOwnFigures(question: string, companies: { name: string; words: string[] }[], first: string, struck: RegExp): string[] {
  const wanted = wantedOnly(question);
  if (/\b(where(?!\s+(?:you|it falls|nobody|no one|possible))|who(?!\s+(?:estimat|said|publish|report|confirm|made|gave|put))|whom|competitors?|rivals?|alternatives?|analysts?|others|beneficiar\w+|industr(?:y|ies))\b/i.test(wanted)) return [];
  const named = companies.map(({ name, words }) => {
    const n = `\\b(?:${words.map((x) => x.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})(?:\\s+(?:group|limited|ltd|private|supermarkets))*`;
    const has = (p: string) => new RegExp(p, "i").test(question);
    const by = new RegExp(`\\b(?:according to|(?:${SAID}|figures?|numbers?|statements?)\\s+(?:by|from))\\s+${n}\\b`, "i").exec(question);
    const own =
      has(`${n}(?:['’]s?)?\\s+own\\b`) ||
      has(`${n}['’]s?(?:\\s*(?:,|and|&)\\s*(?:and\\s+)?[\\w ]{2,40}?['’]s?){1,3}\\s+own\\b`) ||
      has(`${n}\\s+(?:itself|themselves)\\b`) ||
      has(`\\b(?:has|have|did|does|do)\\s+${n}(?:\\s+(?:publicly|officially|ever|so far))*\\s+${SAID}\\b`) ||
      has(`\\b(?:what|${FIGURE})\\s+(?:that\\s+)?${n}\\s+(?:has\\s+|have\\s+)?${SAID}\\b`) ||
      (by !== null && !struck.test(question.slice(by.index + by[0].length)));
    return { name, own, mentioned: has(`${n}\\b`), possessive: has(`${n}['’]s?\\s+(?:[\\w-]+\\s+){0,3}?${FIGURE}\\b`) };
  });
  if (!named.some((c) => c.own)) return [];
  // a competitor named for another reason is part of the question too
  if (named.some((c) => c.mentioned && !c.own && !c.possessive && c.name !== first)) return [];
  return named.filter((c) => c.own || c.possessive).map((c) => c.name);
}

const ORDINARY = new Set(
  "Australia Australian Australians Christmas Boxing Day New Year Black Friday ASX ABS ABC UK US USA Britain London Sydney Melbourne Brisbane Perth Adelaide Queensland Victoria NSW WA SA State States United Kingdom Zealand January February March April May June July August September October November December Jan Feb Mar Apr Jun Jul Aug Sep Sept Oct Nov Dec Mon Tue Tues Wed Thu Thur Thurs Fri Sat Sun Monday Tuesday Wednesday Thursday Friday Saturday Sunday I AUD USD DDoS DDOS IT AI Q1 Q2 Q3 Q4 FY26 FY27 The A An And Or In Of For Which What Who Where When Why How Did Do Does Has Have Is Are Was Were Will Can Could Please Answer Give Show List Estimate Confirm Explain Tell Compare Summarise Summarize Group Limited Ltd Private Warehouse Supermarkets Department Telegraph Spillway Cascade JSON CSV URL URLs API PDF HTML Markdown".split(" "),
);

/** Companies the question names that are not in `known`, and whether each is named as having had an incident itself. */
export function otherCompanies(question: string, known: string[], struck: RegExp): { name: string; ownIncident: boolean }[] {
  let text = question;
  for (const k of [...known].sort((a, b) => b.length - a.length)) text = text.replace(new RegExp(`(?<![\\w&])${k.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\w&])`, "gi"), (m) => "_".repeat(m.length));
  const out: { name: string; ownIncident: boolean }[] = [];
  for (const m of text.matchAll(/\b[A-Z](?:[\w&-]|\.(?=\w))*(?:\s+(?:(?:&|and|of)\s+)?(?:[A-Z](?:[\w&-]|\.(?=\w))*|\d{1,3}\b))*/g)) {
    // a full stop ends a name, so two sentences are never read as one; an opening word or a month can be joined to a name: trim both ends
    const words = m[0].replace(/[.]+$/, "").split(/\s+/);
    const plain = (w: string | undefined) => w !== undefined && (ORDINARY.has(w) || /^(&|and|of|\d+)$/.test(w));
    while (words.length && plain(words[0])) words.shift();
    while (words.length && plain(words.at(-1)) && !/^\d+$/.test(words.at(-1)!)) words.pop();
    if (words.length > 1 && /^\d+$/.test(words.at(-1)!) && plain(words.at(-2))) words.splice(-2);
    const name = words.join(" ");
    // a lone word opening a sentence is capitalised anyway: it is a name only if something is said of it
    const opens = /(^|[.?!]\s+)$/.test(text.slice(0, m.index));
    if (opens && words.length === 1 && /^[A-Z][a-z]+$/.test(name) && !/^(['’]s|\s+(gained|lost|vs\.?|versus)\b)/.test(text.slice(m.index + m[0].length))) continue;
    if (name.length < 2 || out.some((o) => o.name === name)) continue;
    out.push({ name, ownIncident: struck.test(text.slice(m.index + m[0].length)) });
  }
  return out;
}
