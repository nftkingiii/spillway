import type { Http } from "./http.ts";
import type { Query } from "./question.ts";
import { contentWords, decode, plain, words } from "./text.ts";

/* eslint-disable @typescript-eslint/no-explicit-any */
export interface Doc {
  title: string;
  abstract: string;
  /** the authors' own conclusion, when the abstract labels one */
  conclusion: string;
  url: string;
  doi: string | null;
  year: number | null;
  venue: string;
  author: string;
  types: string[];
  cited: number;
  via: "Europe PMC" | "PubMed" | "Crossref" | "arXiv" | "Wikipedia" | "OpenAlex";
}

export type Source = { name: Doc["via"]; run: () => Promise<Doc[]> };

const CONCLUSION = /\b(?:conclusions?(?: and \w+(?: \w+)?)?|interpretation|authors' conclusions)\s*:\s*/i;
const AFTER = /\s*\b(?:trial registration|registration|funding|keywords?|systematic review registration|prospero|limitations|copyright|clinical trial)\b[^.]{0,40}:.*$/i;

function conclusionOf(abstract: string): string {
  const at = abstract.split(CONCLUSION);
  return at.length > 1 ? at.at(-1)!.replace(AFTER, "").trim() : "";
}

const doc = (d: Omit<Doc, "conclusion"> & { conclusion?: string }): Doc => ({ ...d, title: d.title.replace(/\s*\.$/, ""), conclusion: d.conclusion || conclusionOf(d.abstract) });

/** The words a source is searched with: each concept's main wordings. */
const orGroup = (terms: string[], field: string) => `(${terms.slice(0, 6).map((t) => `${field}:"${t.replace(/"/g, "")}"`).join(" OR ")})`;
const keyText = (q: Query) => [...q.subject.map((c) => c.terms[0]!), ...(q.outcome ? [q.outcome.label] : q.lens ? ["health"] : [])].join(" ");

export function parseEuropePmc(json: any): Doc[] {
  return (json?.resultList?.result ?? []).map((r: any) =>
    doc({
      title: plain(String(r.title ?? "")),
      abstract: plain(String(r.abstractText ?? "")),
      url: r.pmid ? `https://pubmed.ncbi.nlm.nih.gov/${r.pmid}/` : r.doi ? `https://doi.org/${r.doi}` : `https://europepmc.org/article/${r.source}/${r.id}`,
      doi: r.doi?.toLowerCase() ?? null,
      year: Number(r.pubYear) || null,
      venue: r.journalInfo?.journal?.title ?? (r.source === "PPR" ? "preprint" : ""),
      author: String(r.authorString ?? "").split(/[ ,]/)[0] ?? "",
      types: [...(r.pubTypeList?.pubType ?? []), ...(r.source === "PPR" ? ["preprint"] : [])].map((t: string) => t.toLowerCase()),
      cited: Number(r.citedByCount) || 0,
      via: "Europe PMC",
    }),
  );
}

function europePmc(http: Http, q: Query, year: number): Source[] {
  const groups = q.comparison
    ? q.subject.map((c) => orGroup(c.terms, "TITLE_ABS"))
    : [orGroup(q.subject[0]!.terms, "TITLE"), ...q.subject.slice(1, 3).map((c) => orGroup(c.terms, "TITLE_ABS"))];
  if (q.outcome) groups.push(orGroup(q.outcome.terms, q.comparison ? "TITLE_ABS" : "TITLE"));
  if (q.lens) groups.push(orGroup(["health", "safety", "mortality", "disease", "risk", "toxicity"], "TITLE"));
  const base = `${groups.join(" AND ")} AND HAS_ABSTRACT:y`;
  const recent = q.latest ? ` AND PUB_YEAR:[${year - 5} TO ${year}]` : "";
  const get = async (query: string) =>
    parseEuropePmc(await http.json(`https://www.ebi.ac.uk/europepmc/webservices/rest/search?${new URLSearchParams({ query, format: "json", resultType: "core", pageSize: "20" })}`));
  return [
    { name: "Europe PMC", run: () => get(`${base}${recent} AND (PUB_TYPE:"meta-analysis" OR PUB_TYPE:"systematic review" OR PUB_TYPE:"randomized controlled trial")`) },
    { name: "Europe PMC", run: () => get(`${base}${recent}`) },
  ];
}

export function parsePubmed(xml: string): Doc[] {
  const tag = (s: string, name: string) => plain(s.match(new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`))?.[1] ?? "");
  return xml.split("<PubmedArticle>").slice(1).map((a) => {
    const parts = [...a.matchAll(/<AbstractText([^>]*)>([\s\S]*?)<\/AbstractText>/g)].map((m) => ({ label: m[1]!.match(/Label="([^"]*)"/)?.[1] ?? "", text: plain(m[2]!) }));
    const pmid = tag(a, "PMID");
    return doc({
      title: tag(a, "ArticleTitle"),
      abstract: parts.map((p) => p.text).join(" "),
      conclusion: parts.filter((p) => /conclu|interpretation/i.test(p.label)).map((p) => p.text).join(" "),
      url: `https://pubmed.ncbi.nlm.nih.gov/${pmid}/`,
      doi: a.match(/<ArticleId IdType="doi">([^<]+)</)?.[1]?.toLowerCase() ?? null,
      year: Number(a.match(/<PubDate>[\s\S]*?<(?:Year|MedlineDate)>(\d{4})/)?.[1]) || null,
      venue: tag(a, "ISOAbbreviation"),
      author: tag(a.match(/<Author[\s>][\s\S]*?<\/Author>/)?.[0] ?? "", "LastName"),
      types: [...a.matchAll(/<PublicationType[^>]*>([^<]*)</g)].map((m) => m[1]!.toLowerCase()),
      cited: 0,
      via: "PubMed",
    });
  });
}

function pubmed(http: Http, q: Query, year: number): Source {
  const base = "https://eutils.ncbi.nlm.nih.gov/entrez/eutils";
  const group = (terms: string[], field: string) => `(${terms.slice(0, 6).map((t) => `"${t.replace(/"/g, "")}"[${field}]`).join(" OR ")})`;
  const term = [
    ...q.subject.slice(0, 3).map((c, i) => group(c.terms, i === 0 && !q.comparison ? "ti" : "tiab")),
    ...(q.outcome ? [group(q.outcome.terms, "tiab")] : []),
    "(meta-analysis[pt] OR systematic[sb] OR randomized controlled trial[pt])",
    "hasabstract",
    ...(q.latest ? [`${year - 5}:${year}[dp]`] : []),
  ].join(" AND ");
  return {
    name: "PubMed",
    run: async () => {
      const found = await http.json(`${base}/esearch.fcgi?${new URLSearchParams({ db: "pubmed", retmode: "json", retmax: "10", sort: "relevance", tool: "spillway", term })}`);
      const ids: string[] = found?.esearchresult?.idlist ?? [];
      return ids.length ? parsePubmed(await http.text(`${base}/efetch.fcgi?${new URLSearchParams({ db: "pubmed", id: ids.join(","), retmode: "xml", tool: "spillway" })}`)) : [];
    },
  };
}

export function parseCrossref(json: any): Doc[] {
  return (json?.message?.items ?? []).map((r: any) =>
    doc({
      title: plain(String(r.title?.[0] ?? "")),
      abstract: plain(String(r.abstract ?? "")).replace(/^abstract:?\s*/i, ""),
      url: `https://doi.org/${r.DOI}`,
      doi: String(r.DOI ?? "").toLowerCase() || null,
      year: r.issued?.["date-parts"]?.[0]?.[0] ?? null,
      venue: decode(r["container-title"]?.[0] ?? ""),
      author: r.author?.[0]?.family ?? "",
      types: r.type === "posted-content" ? ["preprint"] : [],
      cited: Number(r["is-referenced-by-count"]) || 0,
      via: "Crossref",
    }),
  );
}

function crossref(http: Http, q: Query, year: number): Source {
  const filter = ["has-abstract:true", "type:journal-article", ...(q.latest ? [`from-pub-date:${year - 5}-01-01`] : [])].join(",");
  const params = new URLSearchParams({ "query.bibliographic": keyText(q), filter, rows: "25", select: "title,abstract,DOI,issued,container-title,author,is-referenced-by-count,type" });
  return { name: "Crossref", run: async () => parseCrossref(await http.json(`https://api.crossref.org/works?${params}`)) };
}

export function parseArxiv(xml: string): Doc[] {
  const tag = (s: string, name: string) => plain(s.match(new RegExp(`<${name}[^>]*>([\\s\\S]*?)</${name}>`))?.[1] ?? "");
  return xml.split("<entry>").slice(1).map((e) =>
    doc({
      title: tag(e, "title"),
      abstract: tag(e, "summary"),
      url: tag(e, "id").replace(/^http:/, "https:").replace(/v\d+$/, ""),
      doi: null,
      year: Number(tag(e, "published").slice(0, 4)) || null,
      venue: "arXiv preprint",
      author: tag(e, "name").split(" ").at(-1) ?? "",
      types: ["preprint"],
      cited: 0,
      via: "arXiv",
    }),
  );
}

function arxiv(http: Http, q: Query): Source {
  const all = [...q.subject, ...(q.outcome ? [q.outcome] : [])].slice(0, 3);
  const search_query = all.map((c, i) => `(${c.terms.slice(0, 4).map((t) => `${i === 0 ? "ti" : "abs"}:"${words(t).join(" ")}"`).join(" OR ")})`).join(" AND ");
  const params = new URLSearchParams({ search_query, max_results: "15", sortBy: "relevance" });
  return { name: "arXiv", run: async () => parseArxiv(await http.text(`https://export.arxiv.org/api/query?${params}`)) };
}

export function parseWikipedia(json: any): Doc[] {
  return (Object.values(json?.query?.pages ?? {}) as any[])
    .sort((a, b) => a.index - b.index)
    .filter((p) => p.extract && !/\(disambiguation\)$/.test(p.title) && !/\bmay (also )?refer to\b/.test(p.extract.slice(0, 200)))
    .map((p) =>
      doc({
        title: p.title,
        abstract: String(p.extract).replace(/\n+(?:==+ *[^=\n]+ *==+\n*)*/g, " ").replace(/==+ *[^=\n]+ *==+/g, " ").replace(/\s+/g, " ").trim(),
        conclusion: "",
        url: `https://en.wikipedia.org/wiki/${encodeURIComponent(String(p.title).replace(/ /g, "_"))}`,
        doi: null,
        year: null,
        venue: "Wikipedia",
        author: "",
        types: ["reference"],
        cited: 0,
        via: "Wikipedia",
      }),
    );
}

const WIKI = "https://en.wikipedia.org/w/api.php";

/** The top pages for a search: introductions for several, and the whole of the first. */
function wikipedia(http: Http, search: string): Source {
  const page = async (extra: Record<string, string>) =>
    parseWikipedia(await http.json(`${WIKI}?${new URLSearchParams({ action: "query", format: "json", generator: "search", gsrsearch: search, prop: "extracts", explaintext: "1", ...extra })}`));
  return {
    name: "Wikipedia",
    run: async () => {
      const [intros, full] = await Promise.allSettled([page({ gsrlimit: "5", exintro: "1", exlimit: "max" }), page({ gsrlimit: "1", exlimit: "1" })]);
      if (intros.status === "rejected" && full.status === "rejected") throw intros.reason;
      const whole = full.status === "fulfilled" ? full.value : [];
      return [...whole, ...(intros.status === "fulfilled" ? intros.value : []).filter((d) => !whole.some((w) => w.url === d.url))];
    },
  };
}

export function parseOpenAlex(json: any): Doc[] {
  return (json?.results ?? []).map((r: any) => {
    const at: string[] = [];
    for (const [w, positions] of Object.entries((r.abstract_inverted_index ?? {}) as Record<string, number[]>)) for (const p of positions) at[p] = w;
    return doc({
      title: plain(String(r.title ?? "")),
      abstract: plain(at.filter(Boolean).join(" ")),
      url: r.doi ?? r.id,
      doi: r.doi?.replace("https://doi.org/", "").toLowerCase() ?? null,
      year: r.publication_year ?? null,
      venue: r.primary_location?.source?.display_name ?? "",
      author: r.authorships?.[0]?.author?.display_name?.split(" ").at(-1) ?? "",
      types: r.type === "preprint" ? ["preprint"] : r.type === "review" ? ["review"] : [],
      cited: Number(r.cited_by_count) || 0,
      via: "OpenAlex",
    });
  });
}

export function openAlex(http: Http, q: Query): Source {
  const params = new URLSearchParams({ search: keyText(q), "per-page": "20", filter: "has_abstract:true,is_retracted:false" });
  return { name: "OpenAlex", run: async () => parseOpenAlex(await http.json(`https://api.openalex.org/works?${params}`)) };
}

export function sourcesFor(http: Http, q: Query, year: number): Source[] {
  const list: Source[] = [];
  const wiki = q.comparison ? q.subject.map((c) => wikipedia(http, c.label)) : [wikipedia(http, contentWords(q.topic).slice(0, 8).join(" ") || keyText(q))];
  list.push(...wiki);
  if (q.health) list.push(...europePmc(http, q, year), pubmed(http, q, year), crossref(http, q, year));
  else {
    list.push(crossref(http, q, year), europePmc(http, q, year)[1]!);
    if (q.technical) list.push(arxiv(http, q));
  }
  return list;
}
