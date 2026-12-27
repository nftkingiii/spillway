import { asksOwnFigures, asksRecovery, asksWhoWasHit, caveats, otherCompanies, writtenAsOf, writtenSince } from "./ask.ts";

const sydney = new Intl.DateTimeFormat("en-CA", { timeZone: "Australia/Sydney", year: "numeric", month: "2-digit", day: "2-digit" });
export const sydneyDay = (at: Date): string => sydney.format(at);

export type Evidence = {
  id: string;
  company: string;
  phase: "before" | "after";
  /** confirmed: a reported figure. estimated: anyone's estimate or forecast. statement: words with no figure. */
  basis: "confirmed" | "estimated" | "statement";
  /** true only when the source itself connects this to the incident */
  linked_to_incident: boolean;
  published: string;
  publisher: string;
  source_type: string;
  url: string;
  quote: string;
  measure?: string;
  estimated_by?: string;
  /** a part of the business the record is about, such as poultry; said in the answer after the main figures */
  topic?: string;
  /** the id of a figure this one is already inside, so the two are never added or counted twice */
  part_of?: string;
  /** says whether service was, or still is not, back */
  recovery?: boolean;
};

export type Incident = {
  id: string;
  business: string;
  aliases: string[];
  /** names matched only as written ("NAB", not the verb), unless the name is all that was given */
  cased?: string[];
  /** businesses whose data was in the incident; they are matched only when no incident's own name is */
  shops?: string[];
  ticker: string | null;
  sector: string;
  incident_date: string;
  description: string;
  competitors: { name: string; ticker: string | null; named_by: string[] }[];
  evidence: Evidence[];
  pending: { from: string; until: string; what: string }[];
  /** the companies' own exchange notices, listed by title only: ASX limits how their text may be used */
  notices?: { company: string; published: string; title: string; price_sensitive: boolean; url: string }[];
};

export type Data = { checked_on: string; incidents: Incident[] };

const named = (text: string, alias: string) => new RegExp(`\\b${alias}\\b`, "i").test(text);
const escaped = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * A name that is also a verb ("nab"), typed in lower case, counts when it stands where only a name can: before an
 * incident word, after "at" or "leave", or as the subject of "did nab customers ...". "Did Coles nab shoppers" is not one.
 */
const lowerName = (name: string) =>
  new RegExp(
    `\\b${escaped(name)}\\b(?=(?:['’]s)?(?:\\s+(?:bank\\w*|app|online|internet))*\\s+(?:cyber|hack|outage|breach|data breach|ddos|incident|attack|app\\b|bank))|(?<=\\b(?:at|with|leave|left|leaving|quit)\\s)${escaped(name)}\\b|(?<=\\b(?:did|do|does|has|have|were|are|is|was|how many)\\s)${escaped(name)}\\b`,
    "i",
  );

type Mention = { at: number; text: string; incident: Incident; shop: boolean };

/** Where an incident's business, or a shop caught in it, is first named in the text. */
export function mention(incident: Incident, text: string): Mention | null {
  const first = (names: string[], flags: string) =>
    names
      .map((n) => new RegExp(`\\b${escaped(n)}\\b`, flags).exec(text))
      .filter((m) => m !== null)
      .sort((a, b) => a.index - b.index)[0];
  const cased = incident.cased ?? [];
  const shops = incident.shops ?? [];
  const own =
    first([...incident.aliases, ...cased.filter((n) => text.trim().toLowerCase() === n.toLowerCase())], "i") ?? first(cased, "") ?? cased.map((n) => lowerName(n).exec(text)).find((m) => m !== null);
  if (own) return { at: own.index, text: own[0], incident, shop: false };
  const shop = first(shops.filter((n) => !/^[A-Z]/.test(n)), "i") ?? first(shops.filter((n) => /^[A-Z]/.test(n)), "");
  return shop ? { at: shop.index, text: shop[0], incident, shop: true } : null;
}

/** A year before the incident's, with no mention of its own year or later, asks about some other incident. */
function otherYear(text: string, incident: Incident): boolean {
  const years = (text.replace(writtenAsOf(text, "9999-12-31")?.text ?? "", "").match(/\b20\d\d\b/g) ?? []).map(Number);
  return years.length > 0 && years.every((y) => y < Number(incident.incident_date.slice(0, 4)));
}

/** What follows a name when the incident is that company's own: "'s December cyber attack", " outage". */
const STRUCK = /^(?:['’]s?)?(?:\s+[\w-]+){0,2}?\s+(?:cyber|hack|data (?:breach|leak|theft)|breach|ransomware|outage|ddos|attack|incident)/i;

/**
 * The affected business: the one whose name sits against "cyber attack", "outage" and the like; failing that, not one
 * that is only the other incident's competitor; failing that, the one named first.
 */
export function findMention(data: Data, text: string, incidentDate?: string | null): Mention | null {
  const all = data.incidents
    .filter((i) => !incidentDate || Math.abs(Date.parse(i.incident_date) - Date.parse(incidentDate)) <= 14 * 86_400_000)
    .map((i) => mention(i, text))
    .filter((m) => m !== null)
    .filter((m) => !otherYear(text, m.incident));
  const own = all.filter((m) => !m.shop);
  let found = (own.length ? own : all).sort((a, b) => a.at - b.at || b.incident.incident_date.localeCompare(a.incident.incident_date));
  const struck = found.find((m) =>
    STRUCK.test(text.slice(m.at + m.text.length)),
  );
  if (struck) return struck;
  const rival = (m: Mention) => found.some((o) => o !== m && o.incident.competitors.some((c) => named(c.name, escaped(m.text))));
  found = found.filter((m) => !rival(m)).concat(found.filter(rival));
  return found[0] ?? null;
}

/** Other recorded businesses listed beside the one found ("Woolworths, Medibank and DP World"), not ones it is weighed against. */
function listedWith(data: Data, text: string, found: Mention): Mention[] {
  const own = data.incidents.map((i) => mention(i, text)).filter((m) => m !== null && !m.shop && !otherYear(text, m.incident)) as Mention[];
  own.sort((a, b) => a.at - b.at);
  const joined = (a: Mention, b: Mention) => {
    const between = text.slice(a.at + a.text.length, b.at);
    return between.length <= 60 && /(,|&|\b(and|or|vs\.?|versus|with)\b)/i.test(between) && !/\b(from|gain\w*|lose|lost|to|than|after|when|did)\b|[?!]/i.test(between);
  };
  const at = own.findIndex((m) => m.incident === found.incident);
  let from = at;
  let to = at;
  while (from > 0 && joined(own[from - 1]!, own[from]!)) from--;
  while (to < own.length - 1 && joined(own[to]!, own[to + 1]!)) to++;
  return own.slice(from, to + 1).filter((m) => m.incident !== found.incident);
}

export const findIncident = (data: Data, business: string, incidentDate?: string | null): Incident | null =>
  findMention(data, business, incidentDate)?.incident ?? null;

/** A shop caught in the incident that the text names, as the text writes it. */
const shopIn = (incident: Incident, text: string): string | undefined =>
  (incident.shops ?? []).map((n) => new RegExp(`\\b${escaped(n)}\\b`, /^[A-Z]/.test(n) ? "" : "i").exec(text)?.[0]).find(Boolean);

const display = (n: string) => (/^(ikea|lskd|p\.e\. nation)$/.test(n) ? n.toUpperCase().replace("NATION", "Nation") : /\.com|^kikki/.test(n) ? n : n.replace(/(^|\s)[a-z]/g, (c) => c.toUpperCase()));

/** A competitor the question asks about, matched on any capitalised word of its name. */
function askedAbout<T extends { name: string }>(question: string, competitors: T[]): T | undefined {
  const generic = /^(independent|grocers|warehouse|chemist|and|non|grocery|overlap)$/i;
  return competitors.find((c) => (c.name.match(/[A-Za-z]{3,}/g) ?? []).some((w) => !generic.test(w) && named(question, w)));
}

export type Shift = ReturnType<typeof one> & { also?: ReturnType<typeof one>[] };

/** The answer for the business asked about, and for any other recorded ones listed beside it. */
export function shift(data: Data, business: string, incidentDate: string | null, asOf: string | null, now: Date, question = ""): Shift {
  const main = one(data, business, incidentDate, asOf, now, question);
  const found = findMention(data, business, incidentDate);
  const listed = found && question ? listedWith(data, question, found) : [];
  if (!listed.length) return main;
  const also = listed.map((m) => one(data, m.incident.business, null, asOf, now, "", main.scope !== undefined));
  const answer = [main.answer, ...also.map((a) => `${a.business}: ${a.answer}`)].join(" ");
  const sources = [...new Set([main, ...also].flatMap((a) => a.sources))];
  return { ...main, also, answer, brief: answer, sources, source_count: sources.length, confidence: Math.min(main.confidence, ...also.map((a) => a.confidence)) };
}

function one(data: Data, business: string, incidentDate: string | null, asOf: string | null, now: Date, question = "", ownOnly = false) {
  const today = sydneyDay(now);
  const cutoff = asOf && asOf < today ? asOf : today;
  const found = findMention(data, business, incidentDate);
  const incident = found?.incident;
  const base = { business: incident?.business ?? business, as_of: cutoff };

  if (!found || !incident || incident.incident_date > cutoff) {
    const why = incident
      ? `no incident for ${incident.business} had happened by ${cutoff}`
      : `no checked record of an incident for "${business.slice(0, 120)}"${incidentDate ? ` around ${incidentDate}` : ""}; covered: ${data.incidents.map((i) => `${i.business} (${i.incident_date})`).join(", ")}`;
    return {
      ...base,
      scope: undefined as string | undefined,
      status: "unknown",
      confirmed: [],
      estimated: [],
      statements: [],
      competitors: [],
      unknown: [`Where customer spending moved is unknown: ${why}.`],
      answer: `Unknown: ${why}.`,
      reason: why,
      sources: [] as string[],
      source_count: 0,
      brief: `Unknown: ${why}.`,
      confidence: 0,
    };
  }

  const seen = incident.evidence.filter((e) => e.published <= cutoff);
  const of = (basis: Evidence["basis"]) => seen.filter((e) => e.basis === basis);
  const unknown = incident.pending.filter((p) => cutoff >= p.from && cutoff < p.until).map((p) => p.what);

  // a competitor is listed only once a source visible at the cut-off has named it
  const competitors = incident.competitors
    .filter((c) => c.named_by.some((id) => seen.some((e) => e.id === id)))
    .map((c) => {
      // a source may name several companies at once, so the record that named this one counts too
      const gains = seen.filter(
        (e) => (e.company === c.name || (e.basis === "estimated" && c.named_by.includes(e.id))) && e.phase === "after" && e.linked_to_incident,
      );
      const figure = gains.find((e) => e.company === c.name && e.measure);
      // whether a source says it gained, and separately whether anyone has put a number on it
      const gain = gains.some((e) => e.basis === "confirmed") ? "confirmed" : gains.some((e) => e.basis === "estimated") ? "estimated" : gains.length ? "reported" : "unknown";
      if (!figure) unknown.push(`How much ${c.name} gained because of the incident: no published figure.`);
      return { name: c.name, ticker: c.ticker, gain_from_incident: gain, figure: figure?.id ?? "unknown", evidence: seen.filter((e) => e.company === c.name || c.named_by.includes(e.id)).map((e) => e.id) };
    });
  if (!competitors.length) unknown.push("Which competitors could take the demand: no source published by this date names one.");

  const companies = [incident.business, ...competitors.map((c) => c.name)];
  const before_after = companies.map((company) => ({
    company,
    before: seen.filter((e) => e.company === company && e.phase === "before" && e.measure).map((e) => e.id),
    after: seen.filter((e) => e.company === company && e.phase === "after" && e.measure).map((e) => e.id),
  }));
  if (!seen.some((e) => e.company === incident.business && e.phase === "after" && e.measure)) unknown.push(`${incident.business}'s own sales effect: nothing published by ${cutoff}.`);
  if (competitors.length) unknown.push(`How much of ${incident.business}'s lost demand went to each competitor: figures cover different periods and measures and are not subtracted from one another.`);

  // who stands behind a figure is said inside its own item, so it cannot be read as part of the one before
  const basis = (e: Evidence) => (e.basis === "confirmed" ? "; confirmed by the company" : e.estimated_by ? `; estimated by ${e.estimated_by}` : "") + (e.part_of ? "; part of the total above, not on top of it" : "");
  const count = (list: Evidence[], b: Evidence["basis"]) => list.filter((e) => e.basis === b && !e.part_of).length;
  const line = (e: Evidence) => `${e.company}: "${e.quote}" (${e.publisher}, ${e.published}${basis(e)}).`;
  const headline = seen.filter((e) => e.phase === "after" && e.linked_to_incident && e.measure);
  // the figure of the company asked about opens the answer, so it is counted below but not quoted again
  const asked = askedAbout(question, competitors);
  // one that later sources name, but none had by the cut-off, is still answered
  const early = asked ? undefined : askedAbout(question, incident.competitors);
  const rest = headline.filter((e) => e.id !== asked?.figure);
  const figures = headline.length
    ? [
        `Published figures${rest.length < headline.length ? ", including this one" : ""}: ${count(headline, "confirmed")} confirmed, ${count(headline, "estimated")} estimated.`,
        ...rest.filter((e) => e.basis === "confirmed").map(line),
        ...rest.filter((e) => e.basis === "estimated").map(line),
      ].join(" ")
    : `Unknown: no sales figure linked to the incident had been published by ${cutoff}.`;

  const describe = (c: (typeof competitors)[number]) => {
    const e = seen.find((x) => x.id === c.figure);
    if (e) return `${c.name}: gain ${c.gain_from_incident}. "${e.quote}" (${e.publisher}, ${e.published}${basis(e)}).`;
    if (c.gain_from_incident === "reported") {
      const said = seen.find((x) => x.company === c.name && x.linked_to_incident)!;
      return `${c.name}: more customers reported, no figure. "${said.quote}" (${said.publisher}, ${said.published}).`;
    }
    if (c.gain_from_incident === "unknown") return `${c.name}: gain unknown, no source published by ${cutoff} says it gained because of the incident.`;
    return `${c.name}: a gain is expected by ${seen.find((x) => c.evidence.includes(x.id) && x.linked_to_incident && x.estimated_by)?.estimated_by ?? "a third party"}, but no figure has been published.`;
  };
  const without = competitors.filter((c) => c.figure === "unknown" && c !== asked);
  const quoted = new Set(competitors.map((c) => c.evidence).flat());
  const topics = seen.filter((e) => e.topic && !quoted.has(e.id));
  const detail = topics.length ? `Fresh produce and poultry: ${topics.map(line).join(" ")}` : "";
  // an incident for which nothing on spending has been found says so first, then what is known
  const silent = !incident.competitors.length && !headline.length;
  const known = seen.filter((e) => e.phase === "after" && e.linked_to_incident).map(line);
  const caught = found.shop ? found.text : shopIn(incident, question);
  const shop = caught ? `${caught} is reported as one of the businesses whose customer data was in the breach at ${incident.business}.` : "";
  const { notes, limit } = caveats(question, incident.business);
  const since = writtenSince(question, today);
  if (since) {
    const fresh = seen.filter((e) => e.published > since.date);
    notes.push(`Published after ${since.date}: ${fresh.length ? `${fresh.length} of the ${seen.length} records (${[...new Set(fresh.map((e) => e.company))].join(", ")})` : "no record"}.`);
  }
  if (asksRecovery(question)) {
    const back = seen.filter((e) => e.recovery).sort((a, b) => a.published.localeCompare(b.published)).at(-1);
    notes.push(back ? `On recovery: ${line(back)}` : `Whether ${incident.business} has recovered is not in these records.`);
  }
  if (incident.shops && asksWhoWasHit(question)) notes.push(`Businesses reported in the breach at ${incident.business}: ${incident.shops.map(display).join(", ")}.`);
  if (early) notes.push(`${early.name}: gain unknown, no source published by ${cutoff} says it gained because of the incident.`);
  const known_names = [incident.business, ...incident.aliases, ...(incident.cased ?? []), ...(incident.shops ?? []), ...incident.competitors.flatMap((c) => c.name.match(/[A-Za-z]{3,}/g) ?? []), ...listedWith(data, question, found).map((m) => m.text), ...seen.map((e) => e.company)];
  for (const o of otherCompanies(question, known_names, STRUCK)) {
    const note = o.ownIncident ? `${o.name}: its own incident is not in these records, so that part is not answered.` : `${o.name}: no source read here says whether it gained or lost because of this incident.`;
    notes.push(note);
    unknown.push(note);
  }
  // the label is for what was asked: one company's gain is not better known because another's loss is confirmed
  const strength = (list: Evidence[]) => (list.some((e) => e.basis === "confirmed") ? 0.85 : list.length ? 0.6 : 0);
  const word = /^(independent|grocers|warehouse|chemist|and|non|grocery|overlap|fresh|produce|growers|all|australian?|households|other|small|retailers|importers|exporters|goods|time|sensitive|theory)$/i;
  const speakers = [...new Set([...incident.competitors.map((c) => c.name), ...incident.evidence.map((e) => e.company)])]
    .filter((c) => c !== incident.business)
    .map((name) => ({ name, words: (name.match(/[A-Za-z]{3,}/g) ?? []).filter((w) => !word.test(w)) }))
    .filter((c) => c.words.length);
  const owners = ownOnly ? [incident.business] : asksOwnFigures(question, [{ name: incident.business, words: [...incident.aliases, ...(incident.cased ?? [])] }, ...speakers], incident.business, STRUCK);
  if (owners.length) {
    // only what each company itself published: its confirmed figures, its own estimates, and, with neither, its own words
    const its = (c: string) => seen.filter((e) => e.company === c && e.phase === "after" && e.linked_to_incident);
    const figured = (c: string) => its(c).filter((e) => e.measure && (e.basis === "confirmed" || e.estimated_by === `${c} itself`));
    const words = (c: string) => its(c).filter((e) => e.basis === "statement" && /company_(statement|release|figures)$/.test(e.source_type));
    const full = (e: Evidence) => `${e.measure ? `${e.measure}: ` : ""}"${e.quote}" (${e.publisher}, ${e.published}${basis(e)}; ${e.url}).`;
    const kept = owners.flatMap((c) => [...figured(c), ...words(c)]);
    const parts = owners.map((c) => {
      const list = figured(c);
      if (list.length) return `${c}${c.endsWith("s") ? "'" : "'s"} own published figures: ${count(list, "confirmed")} confirmed, ${count(list, "estimated")} estimated. ${list.map(full).join(" ")}`;
      const none = `${c}: no sales figure of its own linked to the incident, published by ${cutoff}, is in these records.`;
      unknown.push(none);
      return [none, words(c).length ? `What it has said: ${words(c).map(full).join(" ")}` : ""].filter(Boolean).join(" ");
    });
    const scope = `${owners.join(" and ")}: own published figures only`;
    const text = [...notes, ...parts, "Figures from anyone else are left out, as only these were asked for."].join(" ");
    const its_sources = [...new Set(kept.map((e) => e.url))];
    const sure = Math.min(limit, ...owners.map((c) => strength(figured(c))));
    return {
      ...base,
      scope: scope as string | undefined,
      status: sure ? "evidence" : "unknown",
      incident: { id: incident.id, date: incident.incident_date, sector: incident.sector, description: incident.description },
      confirmed: kept.filter((e) => e.basis === "confirmed"),
      estimated: kept.filter((e) => e.basis === "estimated"),
      statements: kept.filter((e) => e.basis === "statement"),
      competitors: competitors.filter((c) => owners.includes(c.name)),
      unknown: unknown.filter((u) => notes.includes(u) || owners.some((c) => u.startsWith(`${c}:`))),
      answer: text,
      reason: `${kept.length} checked quote(s) from ${owners.join(" and ")} published by ${cutoff}; records last checked ${data.checked_on}`,
      sources: its_sources,
      source_count: its_sources.length,
      brief: text,
      confidence: sure,
    };
  }
  const summary = silent
    ? [
        ...notes,
        shop,
        `Where customer spending went after the ${incident.business} cyber incident of ${incident.incident_date} is unknown: no source read here, published by ${cutoff}, reports lost sales or names a business that gained.`,
        known.length ? `What is published: ${known.join(" ")}` : "",
      ].filter(Boolean).join(" ")
    : [...notes, shop, asked ? describe(asked) : "", figures, ...without.map(describe), detail].filter(Boolean).join(" ");
  const best = asked
    ? asked.figure !== "unknown" ? strength(seen.filter((e) => e.id === asked.figure)) : asked.gain_from_incident === "unknown" ? 0 : 0.4
    : early ? 0 : strength(headline);
  const label = Math.min(best, limit);
  const sources = [...new Set(seen.map((e) => e.url))];
  const notices = (incident.notices ?? []).filter((n) => n.published <= cutoff);

  return {
    ...base,
    scope: undefined as string | undefined,
    status: label ? "evidence" : "unknown",
    incident: { id: incident.id, date: incident.incident_date, sector: incident.sector, description: incident.description },
    confirmed: of("confirmed"),
    estimated: of("estimated"),
    statements: of("statement"),
    competitors,
    before_after,
    unknown,
    ...(notices.length ? { official_notices: notices, official_notices_note: "Links to the companies' own exchange notices, by title; their text is not quoted or summarised here." } : {}),
    answer: summary,
    reason: `${seen.length} checked quote(s) published by ${cutoff}; records last checked ${data.checked_on}`,
    sources,
    source_count: sources.length,
    brief: summary,
    confidence: label,
  };
}
