import { asksRecovery, asksSharePrice, asksWhoWasHit, writtenAsOf } from "./ask.ts";
import { bringsMaterial } from "./research/supplied.ts";
import { mention, type Data } from "./shift.ts";

const CYBER = /\b(cyber[- ]?\w*|hack(s|ed|ing|ers?)?|data (breach|leak|theft)|breach|ransomware|outage|ddos|disruption|attack|incident|(data|details|information|records)\b.{0,20}\b(exposed|leaked|stolen|taken|accessed|compromised))\b/i;
const MOVEMENT = /\b(spend\w*|sales|customers?|shoppers?|policy ?holders?|policies|members|market share|revenue|demand|business|gain\w*|lose|loses|lost|losing|pick(s|ed)? up|switch\w*|benefit\w*|mov(e|ed|es|ing)|went|go|goes|won|winning|winners?|losers?|displaced|cost|changed)\b/i;
const RESEARCH = /\b(stud(y|ies)|research|literature|meta-analys\w+|in general|on average|academic)\b/i;

const named = (text: string, word: string) => new RegExp(`\\b${word}\\b`, "i").test(text);

const SHORT = 500;
const REQUEST = /\?["')\]]?$|^(?:and |also |so |then |now |please |can you |could you |i (?:want|need|would like)|i['’]d like )*\s*(?:where|who|what|which|how|when|did|does|do|has|have|is|are|was|were|list|give|show|tell|find|estimate|explain|compare|trace|identify|name|quantify|separate|report|return|settle|want|to know)\b/i;

/**
 * The part of a long or many-lined message that is the question: its requests, after the lines that name a recorded
 * incident. A short one-line question is returned as it is.
 */
export function focus(data: Data, text: string): string {
  const whole = text.trim();
  if (whole.length <= SHORT && !/\n/.test(whole)) return whole;
  const lines = whole
    .split(/\n+|(?<=[.?!])\s+(?=[A-Z0-9"'(])/)
    .map((l) => l.replace(/^\s*(?:[-*\u2022]|\(?\d{1,2}[.)](?=\s)|\[\d{1,2}\])\s*/, "").trim())
    .filter(Boolean);
  const asks = lines.filter((l) => REQUEST.test(l));
  if (!asks.length) return whole.length <= SHORT ? lines.join(" ") : "";
  const naming = (l: string) => data.incidents.some((i) => mention(i, l));
  const context = asks.some(naming) ? [] : lines.filter((l) => !asks.includes(l) && naming(l) && CYBER.test(l)).slice(0, 3);
  return [...context, ...asks].map((l) => (/[.?!:]$/.test(l) ? l : `${l}.`)).join(" ");
}

/** Whether a question is the speciality: where customer spending went after one company's cyber incident. */
export function isSpendingShift(data: Data, question: string): boolean {
  const q = focus(data, question);
  if (!q || RESEARCH.test(q) || (q !== question.trim() && bringsMaterial(question))) return false;
  const business = data.incidents.find((i) => mention(i, q));
  const itself = data.incidents.some((i) => mention(i, q)?.shop === false);
  if (itself) {
    // follow-ups that name the company but not always the incident
    if (asksRecovery(q)) return true;
    if (CYBER.test(q) && asksSharePrice(q)) return true;
    if (asksWhoWasHit(q) && data.incidents.some((i) => i.shops && mention(i, q)?.shop === false)) return true;
    if (/\b(who|which|what)\b.*\b(win|winning|won|gain\w*|benefit\w*|tak(e|es|ing)|took|pick\w*)\b.*\b(customers?|shoppers?|sales|spending)\b.*\bfrom\b/i.test(q)) return true;
    if (/\b(displaced|lost|losing|moved)\b.*\b(competitors?|rivals?)\b/i.test(q)) return true;
  }
  if (business) {
    // the company alone, or who gained or lost: after an incident, or between it and a recorded competitor
    if (q.split(/\s+/).length <= 3) return true;
    if (!MOVEMENT.test(q)) return false;
    if (writtenAsOf(q, "9999-12-31") || /\bwhere (did|do|has|have)\b.*\b(customers?|spending|shoppers?|members|policy ?holders?)\b.*\b(go|gone|went|move)/i.test(q)) return true;
    if (CYBER.test(q)) return true;
    const rival = data.incidents.some((i) => i.competitors.some((c) => (c.name.match(/[A-Za-z]{3,}/g) ?? []).some((w) => !/^(independent|grocers|warehouse|chemist|and|non|grocery|overlap)$/i.test(w) && named(q, w))));
    return rival;
  }
  // a company with no record: still this question if it names one and asks where its customers went
  const proper = /(?<=[a-z0-9,'’] )[A-Z][A-Za-z&]+/.test(q);
  return proper && CYBER.test(q) && MOVEMENT.test(q) && /\b(spend\w*|sales|customers?|shoppers?|policy ?holders?|members|market share)\b/i.test(q) && !/\b(companies|firms|organi[sz]ations|businesses|industry|industries)\b/i.test(q);
}
