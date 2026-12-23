import type { Data } from "./shift.ts";

const CYBER = /\b(cyber[- ]?\w*|hack(s|ed|ing|ers?)?|data (breach|leak|theft)|breach|ransomware|outage|attack|incident)\b/i;
const MOVEMENT = /\b(spend\w*|sales|customers?|shoppers?|policy ?holders?|policies|members|market share|revenue|demand|business|gain\w*|lose|loses|lost|losing|pick(s|ed)? up|switch\w*|benefit\w*|mov(e|ed|es|ing)|went|go|goes|won|winners?|losers?)\b/i;
const RESEARCH = /\b(stud(y|ies)|research|literature|meta-analys\w+|in general|on average|academic)\b/i;

const named = (text: string, word: string) => new RegExp(`\\b${word}\\b`, "i").test(text);

/** Whether a question is the speciality: where customer spending went after one company's cyber incident. */
export function isSpendingShift(data: Data, question: string): boolean {
  const q = question.trim();
  if (q.length > 500 || RESEARCH.test(q) || /\n/.test(q)) return false;
  const business = data.incidents.find((i) => i.aliases.some((a) => named(q, a)));
  if (business) {
    // the company alone, or who gained or lost: after an incident, or between it and a recorded competitor
    if (q.split(/\s+/).length <= 3) return true;
    if (!MOVEMENT.test(q)) return false;
    if (/\bas of \d{4}-\d{2}-\d{2}\b/i.test(q) || /\bwhere (did|do|has|have)\b.*\b(customers?|spending|shoppers?|members|policy ?holders?)\b.*\b(go|gone|went|move)/i.test(q)) return true;
    if (CYBER.test(q)) return true;
    const rival = data.incidents.some((i) => i.competitors.some((c) => (c.name.match(/[A-Za-z]{3,}/g) ?? []).some((w) => !/^(independent|grocers|warehouse|chemist|and|non|grocery|overlap)$/i.test(w) && named(q, w))));
    return rival;
  }
  // a company with no record: still this question if it names one and asks where its customers went
  const proper = /(?<=[a-z0-9,'’] )[A-Z][A-Za-z&]+/.test(q);
  return proper && CYBER.test(q) && MOVEMENT.test(q) && /\b(spend\w*|sales|customers?|shoppers?|policy ?holders?|members|market share)\b/i.test(q) && !/\b(companies|firms|organi[sz]ations|businesses|industry|industries)\b/i.test(q);
}
