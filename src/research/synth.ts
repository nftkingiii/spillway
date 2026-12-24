import { judge, type Verdict } from "./direction.ts";
import { matches, type Concept, type Query } from "./question.ts";
import type { Doc } from "./sources.ts";
import { clip, contentWords, sentences, stem, words } from "./text.ts";

export interface Result {
  answer: string;
  brief: string;
  sources: string[];
  confidence: number;
  status: "synthesised" | "nothing_found";
  reason: string;
}

export interface Reading {
  doc: Doc;
  kind: string;
  weight: number;
  /** the sentence quoted from this source */
  claim: string;
  verdict?: Verdict;
  score: number;
  narrow?: boolean;
}

export function kindOf(d: Doc): { kind: string; weight: number } {
  const t = `${d.types.join(" ")} ${d.title}`.toLowerCase();
  const design = `${d.title} ${d.abstract}`.toLowerCase();
  if (d.via === "Wikipedia") return { kind: "reference work", weight: 1 };
  if (/umbrella review/.test(design)) return { kind: "umbrella review", weight: 4 };
  if (/meta-?analy/.test(t) || /\b(we|a) (performed |conducted )?meta-analys/.test(design)) return { kind: "meta-analysis", weight: 4 };
  if (/systematic (literature )?review/.test(t) || /\bsystematically (searched|reviewed)\b/.test(design)) return { kind: "systematic review", weight: 3 };
  if (d.types.includes("preprint")) return { kind: "preprint", weight: 0.5 };
  if (/randomi[sz]ed controlled trial/.test(t) || /\b(we|participants were) randomi[sz]/.test(design)) return { kind: "randomised trial", weight: 3 };
  if (/mendelian randomi[sz]ation/.test(design)) return { kind: "Mendelian randomisation study", weight: 2.2 };
  if (/\b(cohort|prospective study|longitudinal|followed up)\b/.test(design)) return { kind: "cohort study", weight: 2 };
  if (/\b(cross-sectional|case-control|survey)\b/.test(design)) return { kind: "observational study", weight: 1.3 };
  if (/\breview\b/.test(t)) return { kind: "review", weight: 1.5 };
  return { kind: "study", weight: 1 };
}

const UNWANTED = /^(correction|corrigendum|erratum|retraction|retracted|withdrawn|comment on|reply|response to|letter|editorial)\b|\b(study protocol|protocol for|a protocol|retracted article|corrigendum)\b/i;
const ANIMAL = /\b(animal models?|preclinical|rodents?|soil|crops?|livestock|poultry|mice|mouse|rats?|murine|zebrafish|drosophila|in vitro|broilers?|piglets?|cattle|canine|cell lines?)\b/i;
const GROUP = /\b(children|adolescents?|pregnan\w*|infants?|elderly|older adults|athletes|women|men|students|nurses|veterans|(patients|people|adults|individuals) with)\b/i;

const REMEDY = /\b(induced|improves?\b.*\b(during|after|following)\b|(during|after|following)\b.*\bimproves?|alleviat|attenuat|counteract|revers|mitigat|amelior|restor|rescu|protect\w* against|induced by|caused by|countermeasure)\w*/i;

/** A study of something else: a remedy for the thing asked about, or another cause's effect on it. */
function offered(title: string, q: Query): boolean {
  if (REMEDY.test(title) && !REMEDY.test(q.topic) && !/\b(treat|therap|remed|prevent|cure)\w*/i.test(q.topic)) return true;
  const other = title.match(/\b(?:effects?|impacts?|efficacy|influence) of (.{3,80}?) (?:on|in|upon|for) /i)?.[1];
  return !!other && !!q.outcome && !q.comparison && !q.subject.some((c) => matches(c, other));
}

/** How much of what was asked a source is about; 0 means it is about something else and must not be used. */
export function relevance(d: Doc, q: Query): number {
  if (!d.title || d.abstract.length < 80 || /in lieu of an abstract|^note:/i.test(d.abstract)) return 0;
  if (UNWANTED.test(d.title) || d.types.some((t) => /retract|published erratum|comment|editorial|letter|protocol|news/.test(t))) return 0;
  if (d.via !== "Wikipedia") {
    if (q.health && ANIMAL.test(d.title) && !ANIMAL.test(q.topic)) return 0;
    if (!q.topic.match(/covid|pandemic/i) && /covid|sars-cov|pandemic/i.test(d.title) && q.health && !q.subject.some((c) => /work/i.test(c.label))) return 0;
  }
  if (d.via !== "Wikipedia" && offered(d.title, q)) return 0;
  const whole = `${d.title} ${d.abstract}`;
  const inTitle = (c: Concept) => matches(c, d.title);
  if (d.via === "Wikipedia") {
    const head = `${d.title}. ${d.abstract.slice(0, 700)}`;
    const all = [...q.subject, ...(q.outcome ? [q.outcome] : [])];
    const here = all.filter((c) => matches(c, head)).length;
    const titled = all.some(inTitle) || contentWords(d.title).some((w) => contentWords(q.topic).map(stem).includes(stem(w)));
    return here && titled ? here / all.length : 0;
  }
  let score = 0;
  if (q.comparison) {
    if (!q.subject.every((c) => matches(c, whole)) || !q.subject.some(inTitle)) return 0;
    if (q.outcome && !matches(q.outcome, whole)) return 0;
    score = q.subject.filter(inTitle).length + (q.outcome && inTitle(q.outcome) ? 1.5 : 0);
  } else if (q.outcome) {
    // the study has to be about the thing asked about, and reach the outcome asked about
    if (!inTitle(q.subject[0]!) || !q.subject.every((c) => matches(c, whole)) || !matches(q.outcome, whole)) return 0;
    score = 1 + (inTitle(q.outcome) ? 1.5 : 0);
  } else {
    const found = q.subject.filter((c) => matches(c, whole)).length;
    const titled = q.subject.filter(inTitle).length;
    const need = q.subject.length <= 2 ? q.subject.length : Math.ceil(q.subject.length * 0.7);
    if (found < need || titled < Math.min(q.subject.length, q.subject.length >= 3 ? 2 : 1)) return 0;
    score = found / q.subject.length + titled / q.subject.length;
  }
  if (q.lens) {
    if (!q.lens.test(whole)) return 0;
    if (q.lens.test(d.title)) score += 1;
  }
  if (/\bschool weeks?\b|\bschool week\b/i.test(d.title) && !/school/i.test(q.topic)) return 0;
  if (/\bdeficien\w+/i.test(d.title) && /\bsupplement\w*/i.test(q.topic) && !/\bsupplement\w*/i.test(d.title)) return 0;
  // a study of giving the thing up is not a study of the thing
  if (/\b(cessation|quitting|continued|abstinence|withdrawal)\b/i.test(d.title) && !/\b(cessation|quit\w*|stop\w*|abstinence|withdrawal)\b/i.test(q.topic)) return 0;
  if (GROUP.test(d.title) && !GROUP.test(q.topic)) score -= 0.8;
  return Math.max(0.1, score);
}

const HEDGE = /\b(further|future|more|additional|larger|high(er)?[- ]quality|rigorous) ([\w-]+ ){0,4}(research|studies|study|trials|work|evidence|investigations?)\b|\b(is|are) (needed|warranted|required|necessary)\b/i;
const PURPOSE = /\b(conducted to (examine|investigate|assess|test|determine)|to (examine|assess|investigate|determine|evaluate) (if|whether|the)|(review|study) is guided|this ([\w-]+ )?(review|study|paper|article) (examines|investigates|explores|will)|aim(s|ed)?|objectives?|purpose|this (study|review|paper|article) (investigat|examin|explor|assess|evaluat|discuss|present|provid|analy[sz]|address|summari[sz]|seek)|we (aimed|sought|investigated|examined|conducted|performed|searched|discuss|review|explore))\b/i;
const METHOD = /\b(databases?|were searched|pubmed|embase|inclusion criteria|were included|were extracted|random-effects model|registered)\b/i;
const CUE = /\b(in conclusion|conclusions?|overall|our (findings|results|analysis)|these (findings|results|data)|the (findings|results|evidence) (suggest|show|indicat)|we (conclude|found|find|show)|this (study|review|meta-analysis) (shows|found|suggests|indicates)|evidence (suggests|indicates|shows)|taken together|pooled)\b/i;
/** What others had found before is context, not this source's finding. */
const PRIOR = /\b(previous|prior|earlier|existing) (randomi[sz]ed [\w ]+|stud(y|ies)|research|reviews?|trials?|meta-analys[ei]s)\b|^keywords?\b/i;
const EMPTY = /\b(are|is) (discussed|presented|reviewed|described|summari[sz]ed|outlined|highlighted)\b|\bimplications? (of|for) [\w ]+(are|is) /i;
/** Words that report a result. A sentence without one states no finding, whatever it is about. */
const RESULT = /\b(found|finds?|show(s|ed|n)?|suggest(s|ed)?|indicat(es|ed)|reveal\w*|demonstrat\w+|conclud\w+|associat(ed|ion)|link(ed)?|correlat\w+|reduc(es|ed|tion)|lower(s|ed)?|increas(es|ed)|decreas(es|ed)|improv(es|ed|ement)|impair\w*|prevent(s|ed|ing)?|effective|efficacious|effects? (on|of)|no (significant |clear )?\w+|did not|does not|higher|risk ratio|odds ratio|hazard ratio|mean difference|than|beneficial|harmful|protective|estimated|projected|will (rise|reach|increase))\b/i;
const BACKGROUND = /^(background|introduction|context|rationale|aims?|objectives?|purpose|methods?)\b|\b(remains? (unclear|uncertain|unknown|controversial|debated|poorly understood)|has (received|gained|attracted)|is (a|an) (major|growing|common|important|serious|leading)|(has|have) (become|been (proposed|suggested|increasing))|increasingly|little is known|growing (interest|concern|body))\b/i;
const PLANNED = /\bwill be (conducted|searched|assessed|included|analy[sz]ed|recruited|randomi[sz]ed|performed|extracted|used)\b/i;
const REFERS = /\b(it|its|consumption|intake|supplementation|intervention|treatment|programme?|polic(y|ies)|these|this|they|exposure|use)\b/i;
const METHODISH = /\b(method(olog\w+)?|framework|algorithm|novel approach|bibliometric|scoping review|qualitative|perceptions?|attitudes?|awareness|knowledge of)\b/i;
const PLACE = /\b(China|Chinese|India\w*|Iran\w*|Japan\w*|Korea\w*|Brazil\w*|Ethiopia\w*|Nigeria\w*|Africa\w*|Europe\w*|Asia\w*|Australia\w*|Canada|Canadian|United States|US|USA|UK|England|German\w*|Swed\w+|Norw\w+|Spain|Spanish|Italy|Italian|Turk\w+|Saudi|Pakistan\w*|Bangladesh\w*|Indonesia\w*|Malaysia\w*|Mexic\w+|Baltic|Mediterranean|Arctic|Antarctic)\b/;
const KINDS = /\b(older|elderly|children|paediatric|pediatric|infants?|neonat\w*|adolescents?|pregnan\w*|women|men|athletes?|students|nurses|veterans|inpatients|hospitali[sz]ed|critically ill|(patients|people|adults|individuals|women|men|children|subjects) (with|undergoing|receiving)|diabetic|cancer survivors|NAFLD|post-?operative)\b/i;

/** About a narrower group, place or method than was asked: it may support an answer but not set it. */
export function narrow(title: string, claim: string, q: Query): boolean {
  const asked = `${q.topic} ${q.subject.map((c) => c.label).join(" ")} ${q.outcome?.label ?? ""}`;
  const extra = (re: RegExp, s: string) => {
    const hit = s.match(re)?.[0];
    return !!hit && !re.test(asked);
  };
  return extra(KINDS, title) || extra(PLACE, title) || (!q.technical && extra(METHODISH, title)) || /\b(in|among) (this |these |the )?(elderly|older|pregnant|critically ill|hospitali[sz]ed)\b|\bin this [\w ]{0,20}(population|subgroup)\b/i.test(claim) && !KINDS.test(asked) || /^(in|among|for) (older|elderly|children|patients|women|men|those|the subgroup)\b|\bsubgroups?\b/i.test(claim);
}

/** The text with its own abbreviations written out, for matching only: quotes are taken as written. */
function writeOut(abstract: string): (s: string) => string {
  const found: [RegExp, string][] = [];
  for (const m of abstract.matchAll(/((?:[A-Za-z][\w-]*[ -]){1,7})\(([A-Z][A-Za-z0-9-]{1,7}?)s?\)/g)) {
    const before = m[1]!.trim().split(" ");
    const short = m[2]!;
    let at = -1;
    for (let i = before.length - 1; i >= Math.max(0, before.length - short.length - 2); i--) if (before[i]![0]!.toLowerCase() === short[0]!.toLowerCase()) at = i;
    if (at >= 0) found.push([new RegExp(`\\b${short}s?\\b`, "g"), before.slice(at).join(" ")]);
  }
  return (s) => found.reduce((t, [re, long]) => t.replace(re, long), s);
}

interface Claim {
  claim: string;
  score: number;
  verdict?: Verdict;
}

/** The one sentence of an abstract that best states its result on what was asked, and which way it points. */
export function claimOf(d: Doc, q: Query): Claim | null {
  if (PLANNED.test(d.abstract)) return null;
  const all = sentences(d.abstract);
  const own = d.conclusion ? sentences(d.conclusion) : [];
  // without labelled conclusions, the opening third is background
  const pool = own.length ? own : all.slice(all.length > 3 ? Math.floor(all.length / 3) : 0);
  const full = writeOut(d.abstract);
  const read = (list: string[], conclusions: boolean): (Claim & { i: number })[] =>
    list.flatMap((s, i) => {
      if (s.length < 40 || s.length > 600 || /\?$/.test(s) || /^keywords?\b/i.test(s)) return [];
      const t = full(s);
      if (PURPOSE.test(s) || METHOD.test(s) || EMPTY.test(s) || PRIOR.test(s) || !RESULT.test(t) || (BACKGROUND.test(s) && !CUE.test(s))) return [];
      const named = q.subject.filter((c) => matches(c, t)).length;
      const outcome = q.outcome ? matches(q.outcome, t) : false;
      // both what acts and what it acts on, in the sentence or in the title
      if (q.comparison) {
        if (!named && !(q.outcome && outcome)) return [];
      } else if (q.outcome) {
        if (!outcome && !matches(q.outcome, d.title)) return [];
        if (!named && !(outcome && (REFERS.test(t) || own.length))) return [];
        if (!outcome && !named) return [];
      } else if (!named) return [];
      const implied = named > 0 && !!q.outcome && matches(q.outcome, d.title);
      const verdict = named > 0 || REFERS.test(t) ? judge(t, q, implied) : undefined;
      let score = Math.min(named, 2) * 3 + (outcome ? 3 : 0) + (verdict ? 2 : 0) + (conclusions ? 3 : 0) + (i / list.length) * 2;
      if (CUE.test(s)) score += 3;
      if (q.lens?.test(s)) score += 3;
      if (q.comparison && /\b(than|compared|versus|lower|higher|less|more|fewer)\b/i.test(t)) score += 4 + (named > 1 ? 2 : 0);
      if (q.howMuch && /\d[\d.,]*\s?(%|percent|m\b|cm\b|metres?|meters?|years?\b|fold|\u00b0C|kg|billion|million)/i.test(s)) score += 6;
      if (q.comparison && /\b(overall|lifetime|life[- ]cycle|total)\b/i.test(t)) score += 3;
      if (HEDGE.test(s)) score -= 4;
      // a caveat or advice is not the result
      if (/\b(may not be (applicable|generali[sz]able)|should be interpreted|limitations?|with caution|advisable|recommended to)\b/i.test(s)) score -= 6;
      return [{ claim: s, score, verdict, i }];
    });
  let found = read(pool, own.length > 0);
  if (!found.length && own.length) found = read(all.slice(Math.floor(all.length / 3)), false);
  if (!found.length) return null;
  const best = found.reduce((a, b) => (b.score > a.score ? b : a));
  // the source's direction is what its result sentences say together, the quoted one first
  const ways = found.map((f) => f.verdict).filter((v): v is Verdict => !!v);
  const verdict = best.verdict ?? ways.find((v) => v !== "mixed") ?? ways[0];
  return best.score > 0 ? { claim: best.claim, score: best.score, verdict } : null;
}

/** How much a source counts towards the headline: design, how much it pools, age and breadth. */
function weigh(d: Doc, kind: string, weight: number, claim: string, q: Query, year: number): { weight: number; narrow: boolean } {
  const pooled = Number((d.abstract.match(/\b(\d{1,3}) (?:[\w-]+ ){0,3}(?:studies|trials|RCTs|articles|cohorts)\b/i)?.[1] ?? "").replace(/,/g, ""));
  const people = Number((d.abstract.match(/\b(\d{1,3}(?:[, ]\d{3})+|\d{4,}) (?:[\w-]+ ){0,2}(?:participants|patients|people|adults|children|individuals|subjects|students|workers)\b/i)?.[1] ?? "").replace(/[, ]/g, ""));
  const size = 1 + Math.min(Math.log10(1 + (pooled || 0)) / 2, 1) + (people > 10_000 ? 0.4 : people > 1_000 ? 0.2 : 0);
  const age = d.year ? year - d.year : 10;
  const recent = age <= 6 ? 1 : age <= 12 ? 0.7 : 0.4;
  const little = narrow(d.title, claim, q);
  return { weight: weight * size * recent * (little ? 0.2 : 1) * (kind === "preprint" ? 0.4 : 1), narrow: little };
}

export function read(docs: Doc[], q: Query, year: number): Reading[] {
  const seen = new Set<string>();
  const out: Reading[] = [];
  for (const d of docs) {
    if (d.via === "Wikipedia") continue;
    const keys = [d.doi, words(d.title).join(" ")].filter((k): k is string => !!k);
    if (keys.some((k) => seen.has(k))) continue;
    // abbreviations are written out so that a source is not missed for using its own short form
    const full = writeOut(d.abstract);
    const fit = relevance({ ...d, abstract: full(d.abstract) }, q);
    if (!fit) continue;
    const claim = claimOf(d, q);
    if (!claim) continue;
    keys.forEach((k) => seen.add(k));
    const k = kindOf(d);
    const w = weigh(d, k.kind, k.weight, claim.claim, q, year);
    const age = d.year ? Math.max(0, year - d.year) : 10;
    const score = fit * 4 + w.weight * 1.5 + Math.min(claim.score, 14) * 0.45 + Math.log10(1 + d.cited) - Math.min(age, 20) * (q.latest ? 0.35 : 0.1) - (w.narrow ? 6 : 0);
    out.push({ doc: d, kind: k.kind, weight: w.weight, narrow: w.narrow, claim: claim.claim, verdict: claim.verdict, score });
  }
  return out.sort((a, b) => b.score - a.score);
}

/** Sentences of reference pages that answer the question, best first. */
export function background(docs: Doc[], q: Query, max: number): Reading[] {
  const terms = [...new Set(contentWords(q.topic).map(stem))];
  const concepts = [...q.subject, ...(q.outcome ? [q.outcome] : [])];
  const want: RegExp | null = q.why ? /\b(because|due to|caus\w+|led to|result\w* (in|from)|factors?|contribut\w+|owing to|attribut\w+)\b/i : /^when\b/i.test(q.topic) ? /\b(1\d{3}|20\d{2}|BC|AD|century)\b/ : null;
  const out: Reading[] = [];
  // nor is a namesake: "Silk Road (marketplace)" is not about the road
  const namesake = (title: string) => {
    const tag = title.match(/\(([^)]+)\)$/)?.[1];
    return !!tag && !contentWords(tag).some((w) => q.topic.toLowerCase().includes(w));
  };
  // a novel or a film that shares the words is not an account of the thing
  const fiction = /^[^.]{0,200}\b(is|was) an? [^.]{0,80}\b(book|novel|film|album|song|video game|television series|TV series|band|comic)\b/i;
  const pages = docs.filter((d) => d.via === "Wikipedia" && relevance(d, q) > 0 && !namesake(d.title) && (!fiction.test(d.abstract) || /\b(book|novel|film|album|song|game|series|band|comic)\b/i.test(q.topic)));
  pages.forEach((d, page) => {
    if (page > 0 && relevance(d, q) < 0.5) return;
    sentences(d.abstract).forEach((s, i) => {
      if (s.length < 40 || s.length > 450 || /[=\\{}]|\?$/.test(s)) return;
      // one writer's opinion is not what the page reports
      if (/\b(wrote|writes|said|says|argued|argues|claimed|claims|stated|states) that\b|\b(wrote|stated) in \d{4}\b/i.test(s)) return;
      const have = new Set(words(s).map(stem));
      const hit = terms.filter((t) => have.has(t)).length / Math.max(1, terms.length);
      const named = concepts.filter((c) => matches(c, s)).length / concepts.length;
      const cue = want?.test(s) ? (hit > 0 ? 4 : 1.5) : 0;
      const opening = i === 0 ? 2.5 : i < 4 ? 1.2 : 0;
      if (hit + named === 0 && !opening && !cue) return;
      if (/^(this|these|it|they|he|she|however|but|also|for example)\b/i.test(s) && i > 0) return;
      const asked = (q.lens?.test(s) || (q.weighing && /\b(benefit|advantage|risk|concern|safe|drawback|criticis|support|oppos)\w*/i.test(s)) ? 2.5 : 0) + (/scientific consensus/i.test(s) && (q.weighing || q.lens) ? 10 : 0);
      // for a cause, who has argued about it is not an answer
      const debate = q.why && /\b(debate|book|historians? [A-Z]|historiograph\w+)\b/.test(s) ? 5 : 0;
      const score = hit * 4 + named * 3 + cue + opening + asked - debate - page * 0.8 - Math.min(i, 100) * 0.01;
      out.push({ doc: d, kind: "reference work", weight: 1, claim: s, verdict: q.subject.some((c) => matches(c, s)) ? judge(s, q, false) : undefined, score });
    });
  });
  out.sort((a, b) => b.score - a.score);
  const picked: Reading[] = [];
  for (const r of out) {
    if (picked.length >= max) break;
    if (picked.filter((p) => p.doc === r.doc).length >= (pages.length > 1 ? 2 : max)) continue;
    picked.push(r);
  }
  // weighing something up needs the other side of the scale
  const against = /\b(risks?|concerns?|accidents?|dangers?|drawbacks?|harm\w*|criticis\w+|oppos\w+|disadvantages?)\b/i;
  if (q.weighing && !picked.some((p) => against.test(p.claim))) {
    const other = out.find((r) => against.test(r.claim));
    if (other) picked.splice(1, picked.length >= max ? 1 : 0, other);
  }
  // a comparison needs both sides
  if (q.comparison)
    for (const c of q.subject)
      if (!picked.some((p) => matches(c, p.doc.title))) {
        const extra = out.find((r) => matches(c, r.doc.title));
        if (extra) picked.splice(Math.max(0, picked.length - 1), 1, extra);
      }
  return picked;
}

/** A figure in a sentence, not a mention of the method or of the interval's width. */
const hasSize = (s: string) => SIZE.test(s.replace(/\b95 ?%( ?(CI|confidence interval)s?)?|\bI ?(2|\u00b2)\b/gi, " "));
const SIZE = /(\b(RR|OR|HR|SMD|MD|WMD|IRR|RD|CI)\b\s*[=:,]?\s*[-\u2212]?\d|(relative risk|risk ratio|odds ratio|hazard ratio|mean difference|effect size|elasticit\w+)[^.]{0,40}\d|\d+(\.\d+)?\s?(%|percent\b|percentage points?|mm ?Hg|kg\b))/i;
export const effectSizes = (r: Reading, q: Query): string[] =>
  sentences(r.doc.abstract).filter((s) => s.length <= 340 && hasSize(s) && !METHOD.test(s) && !/^(methods?|background|design|setting|participants)\b|\b(were (randomly )?(assigned|randomi[sz]ed|recruited|enrolled)|participants aged)\b/i.test(s) && (q.outcome ? matches(q.outcome, s) : q.subject.some((c) => matches(c, s))) && !/\b(95 ?% )?(CI|confidence interval)s? (was|were) (calculated|used|estimated)/i.test(s));

const SHORT: Record<Verdict, string> = { favourable: "favourable", unfavourable: "unfavourable", up: "increase", down: "decrease", null: "no clear effect", mixed: "mixed" };

const year = (r: Reading) => (r.doc.year ? String(r.doc.year) : "");
const tag = (r: Reading) => [r.kind, year(r)].filter(Boolean).join(", ");
const quote = (s: string, max = 300) => `"${clip(s.replace(/^(conclusions?|interpretation|originality\/value|findings|results|discussion|significance|implications?|summary)\s*:\s*/i, ""), max).replace(/"/g, "'")}"`;
const cite = (r: Reading, n: number) =>
  `[${n}] ${[r.doc.author && `${r.doc.author} et al.`, clip(r.doc.title, 110) + ".", [r.doc.venue && clip(r.doc.venue, 50), year(r)].filter(Boolean).join(" ")].filter(Boolean).join(" ")} ${r.doc.url}`;
const count = (n: number, word: string) => `${n} ${n === 1 ? word : /y$/.test(word) ? `${word.slice(0, -1)}ies` : /sis$/.test(word) ? `${word.slice(0, -2)}es` : `${word}s`}`;
const list = (ns: number[]) => ns.map((n) => `[${n}]`).join("");

/** Terms that more than one source raises and the question did not itself use. */
function themes(rs: Reading[], q: Query): string[] {
  const asked = new Set(contentWords(q.topic).map(stem));
  const counts = new Map<string, { word: string; in: Set<number> }>();
  rs.forEach((r, i) => {
    for (const w of contentWords(r.claim)) {
      const k = stem(w);
      if (w.length < 5 || asked.has(k) || /^(result|conclu|signific|associat|analys|effect|increas|reduc|suggest|indicat|higher|lower|potential|improv|includ|provid|highlight|which|however|further|import|differ|overall|level|group|based|present|relat|compar|demonstrat|report|found|show|need|futur|approach|outcom|influenc|factor|consider)/.test(k)) continue;
      const c = counts.get(k) ?? { word: w, in: new Set<number>() };
      c.in.add(i);
      counts.set(k, c);
    }
  });
  return [...counts.values()].filter((c) => c.in.size >= Math.max(2, Math.ceil(rs.length / 2))).sort((a, b) => b.in.size - a.in.size).slice(0, 4).map((c) => c.word);
}

export function nothing(q: Query, searched: string[], failed: string[]): Result {
  const what = q.outcome ? `${q.subject.map((c) => c.label).join(" and ")} in relation to ${q.outcome.label}` : q.topic;
  const answer =
    `No relevant findings: nothing returned by ${searched.join(", ") || "the sources"} was clearly about ${clip(what, 200)}, so there is nothing to synthesise and no conclusion is offered. ` +
    (failed.length ? `${failed.join(", ")} could not be reached for this question, so this may be incomplete. ` : "") +
    "Narrower or more standard terms for the subject and the outcome may find studies.";
  return { answer, brief: clip(`No relevant sources found on ${what}`, 80), sources: [], confidence: 0, status: "nothing_found", reason: "no source passed the relevance filter" };
}

/** A page about the thing asked, not about it in some narrower setting. */
function onTopic(title: string, q: Query): boolean {
  const asked = [q.topic, ...q.subject.flatMap((c) => c.terms), ...(q.outcome?.terms ?? [])].join(" ");
  const have = new Set(contentWords(asked).map(stem));
  return contentWords(title).every((w) => have.has(stem(w)) || /^(effects?|impacts?|performance|health)$/.test(w));
}

const GIVES: Record<Verdict, (s: string, o: string, risk: boolean) => string> = {
  favourable: (s, o, risk) => (risk ? `links ${s} to a lower risk of ${o}` : `links ${s} to a benefit for ${o}`),
  unfavourable: (s, o, risk) => (risk ? `links ${s} to a higher risk of ${o}` : `links ${s} to harm to ${o}`),
  up: (s, o) => `links ${s} to higher ${o}`,
  down: (s, o) => `links ${s} to lower ${o}`,
  null: (s, o) => `shows no clear effect of ${s} on ${o}`,
  mixed: (s, o) => `gives a mixed or conditional picture of ${s} and ${o}`,
};

const question_year = (q: Query): string | null => q.topic.match(/\b(20|21)\d\d\b/)?.[0] ?? q.year;

export function compose(q: Query, docs: Doc[], now: number, searched: string[], failed: string[]): Result {
  const studies = read(docs, q, now);
  const refs = background(docs, q, q.reference ? 4 : 2);
  const usable = studies.filter((r) => !q.reference || r.kind !== "preprint");
  // narrow studies are shown only when there is too little else
  const broad = usable.filter((r) => !r.narrow);
  const pool = broad.length >= 2 ? broad : usable;
  const top = pool.slice(0, q.reference ? 2 : 5);
  const wantRefs = q.reference || top.length < 3;
  const rs = q.reference ? [...refs, ...top] : [...top, ...(wantRefs ? refs.slice(0, top.length ? 1 : 3) : [])];
  if (!rs.length) return nothing(q, searched, failed);

  const urls: string[] = [];
  const cited: Reading[] = [];
  const no = (r: Reading) => {
    if (!urls.includes(r.doc.url)) {
      urls.push(r.doc.url);
      cited.push(r);
    }
    return urls.indexOf(r.doc.url) + 1;
  };
  const outcome = (q.outcome?.label ?? "the outcome").replace(/\s+(risk|incidence)$/i, "");
  // for a disease or a harm, "higher" and "lower" say more than "harmful" and "beneficial"
  const risk = q.polarity === "bad" && !q.quantity && !/\b(treat|therap|manag|cur)\w*/i.test(q.topic);
  const who = q.subject.map((c) => c.label).join(" and ");
  const about = q.outcome ? `${who} and ${outcome}` : q.comparison ? q.subject.map((c) => c.label).join(" versus ") : q.topic;
  const gives = (v: Verdict) => GIVES[v](who, outcome, risk);
  const short = (v: Verdict) => (risk && v === "favourable" ? "lower risk" : risk && v === "unfavourable" ? "higher risk" : SHORT[v]);

  // every readable source counts towards the headline, not only those quoted
  const judged = q.reference || !q.outcome || q.comparison ? [] : pool.filter((r) => r.verdict).slice(0, 14);
  const tally = new Map<Verdict, { rs: Reading[]; w: number }>();
  for (const r of judged) {
    const t = tally.get(r.verdict!) ?? { rs: [], w: 0 };
    t.rs.push(r);
    t.w += r.weight;
    tally.set(r.verdict!, t);
  }
  const ranked = [...tally.entries()].sort((a, b) => b[1].w - a[1].w);
  const total = ranked.reduce((n, [, t]) => n + t.w, 0);
  const [first] = ranked;
  const opposite: Partial<Record<Verdict, Verdict>> = { favourable: "unfavourable", unfavourable: "favourable", up: "down", down: "up" };
  const share = first ? first[1].w / total : 0;
  const against = first && opposite[first[0]] ? (tally.get(opposite[first[0]]!)?.w ?? 0) / total : 0;
  const clear = !!first && judged.length >= 2 && share >= 0.55 && against <= 0.25 && first[1].rs.length * 2 >= judged.length;
  // one direction and "nothing clear" is a leaning; both directions is a disagreement
  const directed = ranked.filter(([v]) => v !== "null" && v !== "mixed");
  const lean = !clear && judged.length >= 2 && directed.length === 1 && directed[0]![1].w / total >= 0.35 && directed[0]![1].w >= (tally.get("null")?.w ?? 0) ? directed[0] : undefined;

  const strong = /meta-analysis|systematic|umbrella|randomised trial/;
  const pooled = (judged.length ? judged : rs).filter((r) => strong.test(r.kind)).length;
  const sure = clear && pooled >= 3 && share >= 0.7 ? "high" : (clear && pooled >= 1) || (!first && pooled >= 3) ? "moderate" : "low";
  const bestOf = (list: Reading[]) => [...list].sort((a, b) => b.score - a.score)[0]!;

  const parts: string[] = [];
  let brief: string;
  let led: Reading;
  const settled = !q.reference && q.outcome && !q.comparison ? background(docs, q, 4).find(
    (r) => onTopic(r.doc.title, q) && q.subject.some((c) => matches(c, r.doc.title)) && q.subject.every((c) => matches(c, r.claim)) && matches({ ...q.outcome!, loose: false }, r.claim) && /\b(caus\w+|rais\w+|increas\w+|lower\w*|reduc\w+|improv\w+|risk|affect\w*|associat\w+|impair\w*|linked|prevent\w*)\b/i.test(r.claim) &&
      /\b(stud(y|ies)|research|evidence|found|shows?|shown|associat\w+|caus\w+|risk|linked|consensus)\b/i.test(r.claim),
  ) : undefined;

  // "how much ... by 2100": a reference page's sentence with the figure answers it better than a study of one effect
  const by = q.howMuch ? question_year(q) : null;
  const figure = q.howMuch && !q.directional
    ? docs.filter((d) => d.via === "Wikipedia" && relevance(d, q) > 0).flatMap((d) => sentences(d.abstract).map((claim) => ({ doc: d, kind: "reference work", weight: 1, claim, score: 0 } as Reading)))
        .find((r) => r.claim.length < 450 && q.subject.every((c) => matches(c, r.claim)) && (!by || r.claim.includes(by)) && /\d(\.\d+)?\s?(to|-|\u2013|and)?\s?[\d.]*\s?(mm|cm|m\b|met(re|er)s?|\u00b0C|%|percent|million|billion|years)/i.test(r.claim))
    : undefined;

  if (figure) {
    led = figure;
    parts.push(`In short, according to Wikipedia: ${quote(figure.claim, 400)} [${no(figure)}]`);
    brief = figure.claim;
  } else if (first && (clear || lean)) {
    const [v, t] = lean ?? first;
    led = bestOf(t.rs);
    const yes = q.asked && v === q.asked ? (lean ? "Possibly yes" : sure === "high" ? "Yes" : "Probably yes") : q.asked && v === "null" ? "Probably not" : q.asked && v === opposite[q.asked] ? (lean ? "Possibly the opposite" : "No, rather the opposite") : lean ? "Tentatively" : "On balance";
    parts.push(`${yes} (${sure} confidence): the evidence found ${gives(v)}${lean ? ", though not every study finds it" : ""}. ${t.rs.length} of ${count(judged.length, "source")} with a readable result ${t.rs.length === 1 ? "says" : "say"} so. The strongest (${tag(led)}) reports: ${quote(led.claim)} [${no(led)}]`);
    brief = `${yes}: ${about}, ${short(v)} (${sure} confidence)`;
  } else if (first && ranked.length > 1 && directed.length >= 1) {
    led = bestOf(judged);
    parts.push(`It is not settled (low confidence): studies of ${about} disagree. ${ranked.map(([v, t]) => `${t.rs.length} ${t.rs.length === 1 ? "reports" : "report"} ${short(v)}`).join(", ")}. The strongest (${tag(led)}) reports: ${quote(led.claim)} [${no(led)}]`);
    brief = `Not settled: studies of ${about} disagree`;
  } else {
    led = q.reference ? rs[0]! : top[0] ?? rs[0]!;
    // one source with no effect among unread ones is no headline
    const v = judged.length >= 2 || (first?.[0] !== "null" && judged.some((r) => strong.test(r.kind))) ? first?.[0] : undefined;
    const intro = q.reference
      ? "In short"
      : v === "null" ? `No clear effect found (low confidence): what was found shows no clear effect of ${who} on ${outcome}. The strongest source (${tag(led)}) reports`
      : v ? `Tentatively (low confidence), from limited evidence: the evidence found ${gives(v)}. The strongest source (${tag(led)}) reports`
      : q.asked || (q.directional && q.outcome && !q.comparison) ? `No firm yes or no (${sure} confidence). The most direct result found (${tag(led)}) is`
      : `The clearest finding (${tag(led)}) is`;
    if (v) led = bestOf(first![1].rs);
    parts.push(`${intro}: ${quote(led.claim, 340)} [${no(led)}]`);
    brief = led.claim;
  }
  if (settled && !q.reference) parts.push(`Wikipedia states: ${quote(settled.claim, 280)} [${no(settled)}]`);

  const others = rs.filter((r) => r.doc.url !== led.doc.url || r.claim !== led.claim).filter((r) => r.claim !== settled?.claim);
  if (others.length)
    parts.push(`Other findings: ${others.slice(0, 5).map((r) => `[${no(r)}] ${tag(r)}${r.verdict && judged.length ? ` (${short(r.verdict)})` : ""}: ${quote(r.claim, 240)}`).join(" ")}`);

  if (ranked.length > 1) parts.push(`Agreement and disagreement: ${ranked.map(([v, t]) => `${t.rs.length} ${short(v)}${t.rs.some((r) => urls.includes(r.doc.url)) ? ` ${list(t.rs.filter((r) => urls.includes(r.doc.url)).map(no))}` : ""}`).join("; ")}.`);
  else if (first) parts.push("Agreement and disagreement: no source with a readable result points another way.");
  else {
    const common = themes(rs, q);
    if (common.length) parts.push(`Common ground: more than one source raises ${common.join(", ")}.`);
  }

  const kinds = new Map<string, Set<string>>();
  for (const r of cited) kinds.set(r.kind, (kinds.get(r.kind) ?? new Set()).add(r.doc.url));
  const years = cited.map((r) => r.doc.year).filter((y): y is number => !!y);
  const strength = pooled >= 3 ? "relatively strong" : pooled >= 1 ? "moderate" : studies.length >= 2 ? "limited" : "weak";
  const notes = [
    `Strength of evidence: ${strength}${ranked.length > 1 && !clear ? " and not consistent" : ""}. Based on ${[...kinds].map(([k, n]) => count(n.size, k)).join(", ")}${years.length ? `, published ${Math.min(...years) === Math.max(...years) ? Math.min(...years) : `${Math.min(...years)}-${Math.max(...years)}`}` : ""}.`,
  ];
  if (cited.some((r) => r.kind === "preprint")) notes.push("Preprints are not peer reviewed.");
  if (q.health && first && !rs.some((r) => r.kind === "randomised trial")) notes.push("Observational findings show association, not proof of cause.");
  notes.push("This reads selected abstracts and reference pages, not full texts or every study.");
  if (failed.length) notes.push(`Not reached this time: ${failed.join(", ")}.`);
  parts.push(notes.join(" "));

  const sizes = rs
    .filter((r) => r.doc.via !== "Wikipedia" && !r.narrow)
    .flatMap((r) => effectSizes(r, q).slice(0, 1).map((s) => ({ s, r })))
    .filter(({ s, r }, i, all) => s !== r.claim && all.findIndex((x) => x.s === s) === i)
    .slice(0, 3);
  if (sizes.length) parts.push(`Effect sizes as reported in the abstracts: ${sizes.map(({ s, r }) => `${quote(s, 340)} [${no(r)}]`).join(" ")}`);

  parts.push(`Sources: ${cited.map((r, i) => cite(r, i + 1)).join(" ")}`);
  const confidence = Math.round(Math.min(0.85, 0.25 + Math.min(pooled, 4) * 0.08 + (clear ? 0.2 : 0) + urls.length * 0.02) * 100) / 100;
  return {
    answer: parts.join("\n\n"),
    brief: clip(brief.replace(/^(first|second|third|finally|moreover|furthermore|however|notably|thus|overall|in conclusion|in addition|additionally),\s*/i, "").replace(/^./, (c) => c.toUpperCase()), 80),
    sources: urls,
    confidence,
    status: "synthesised",
    reason: `${urls.length} relevant source(s) from ${[...new Set(cited.map((r) => r.doc.via))].join(", ")}`,
  };
}
