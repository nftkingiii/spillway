const sydney = new Intl.DateTimeFormat("en-CA", { timeZone: "Australia/Sydney", year: "numeric", month: "2-digit", day: "2-digit" });
const sydneyDay = (at: Date): string => sydney.format(at);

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
    first([...incident.aliases, ...cased.filter((n) => text.trim().toLowerCase() === n.toLowerCase())], "i") ?? first(cased, "");
  if (own) return { at: own.index, text: own[0], incident, shop: false };
  const shop = first(shops.filter((n) => !/^[A-Z]/.test(n)), "i") ?? first(shops.filter((n) => /^[A-Z]/.test(n)), "");
  return shop ? { at: shop.index, text: shop[0], incident, shop: true } : null;
}

/** A year before the incident's, with no mention of its own year or later, asks about some other incident. */
function otherYear(text: string, incident: Incident): boolean {
  const years = (text.replace(/\bas of \d{4}-\d{2}-\d{2}/gi, "").match(/\b20\d\d\b/g) ?? []).map(Number);
  return years.length > 0 && years.every((y) => y < Number(incident.incident_date.slice(0, 4)));
}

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
    /^(?:['’]s?)?(?:\s+[\w-]+){0,2}?\s+(?:cyber|hack|data (?:breach|leak|theft)|breach|ransomware|outage|attack|incident)/i.test(text.slice(m.at + m.text.length)),
  );
  if (struck) return struck;
  const rival = (m: Mention) => found.some((o) => o !== m && o.incident.competitors.some((c) => named(c.name, escaped(m.text))));
  found = found.filter((m) => !rival(m)).concat(found.filter(rival));
  return found[0] ?? null;
}

export const findIncident = (data: Data, business: string, incidentDate?: string | null): Incident | null =>
  findMention(data, business, incidentDate)?.incident ?? null;

/** A competitor the question asks about, matched on any capitalised word of its name. */
function askedAbout<T extends { name: string }>(question: string, competitors: T[]): T | undefined {
  const generic = /^(independent|grocers|warehouse|chemist|and|non|grocery|overlap)$/i;
  return competitors.find((c) => (c.name.match(/[A-Za-z]{3,}/g) ?? []).some((w) => !generic.test(w) && named(question, w)));
}

export function shift(data: Data, business: string, incidentDate: string | null, asOf: string | null, now: Date, question = "") {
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
  const basis = (e: Evidence) => (e.basis === "confirmed" ? "; confirmed by the company" : e.estimated_by ? `; estimated by ${e.estimated_by}` : "");
  const line = (e: Evidence) => `${e.company}: "${e.quote}" (${e.publisher}, ${e.published}${basis(e)}).`;
  const headline = seen.filter((e) => e.phase === "after" && e.linked_to_incident && e.measure);
  // the figure of the company asked about opens the answer, so it is counted below but not quoted again
  const asked = askedAbout(question, competitors);
  const rest = headline.filter((e) => e.id !== asked?.figure);
  const figures = headline.length
    ? [
        `Published figures${rest.length < headline.length ? ", including this one" : ""}: ${headline.filter((e) => e.basis === "confirmed").length} confirmed, ${headline.filter((e) => e.basis === "estimated").length} estimated.`,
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
  const shop = found.shop ? `${found.text} is reported as one of the businesses whose customer data was in the breach at ${incident.business}.` : "";
  const summary = silent
    ? [
        shop,
        `Where customer spending went after the ${incident.business} cyber incident of ${incident.incident_date} is unknown: no source read here, published by ${cutoff}, reports lost sales or names a business that gained.`,
        known.length ? `What is published: ${known.join(" ")}` : "",
      ].filter(Boolean).join(" ")
    : [shop, asked ? describe(asked) : "", figures, ...without.map(describe), detail].filter(Boolean).join(" ");
  const sources = [...new Set(seen.map((e) => e.url))];
  const notices = (incident.notices ?? []).filter((n) => n.published <= cutoff);

  return {
    ...base,
    status: headline.length ? "evidence" : "unknown",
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
    confidence: headline.some((e) => e.basis === "confirmed") ? 0.85 : headline.length ? 0.6 : 0,
  };
}
