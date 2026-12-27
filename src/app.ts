import { writtenAsOf } from "./ask.ts";
import { createModel } from "./gemini.ts";
import { createResearch, type Research } from "./research/index.ts";
import { focus, isSpendingShift } from "./route.ts";
import { shift, sydneyDay, type Data } from "./shift.ts";

export type Reply = { status: number; body: unknown };

const day = (v: string | null | undefined) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v)) ? v : null);

const MAX_QUESTION = 6000;

/** A JSON body's plain fields are read like query parameters; the query wins when both give one. */
export function withBody(query: URLSearchParams, raw: string): URLSearchParams | null {
  if (!raw.trim()) return query;
  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) return null;
  const all = new URLSearchParams(query);
  for (const [k, v] of Object.entries(body)) if ((typeof v === "string" || typeof v === "number") && !all.has(k)) all.set(k, String(v));
  return all;
}

export function createApp(data: Data, now: () => Date = () => new Date(), research: Research = createResearch({ fetch, now, model: createModel({ models: "gemini-3.5-flash-lite,gemini-3.1-flash-lite" }) })) {
  return async function handle(path: string, query: URLSearchParams): Promise<Reply> {
    if (path === "/incidents") {
      return {
        status: 200,
        body: { checked_on: data.checked_on, incidents: data.incidents.map(({ id, business, incident_date, sector }) => ({ id, business, incident_date, sector })) },
      };
    }
    if (path !== "/shift" && path !== "/research") return { status: 404, body: { error: "not_found" } };

    const full = (query.get("question") ?? query.get("business") ?? query.get("query") ?? "").trim();
    if (path === "/research" && full.length > MAX_QUESTION) return { status: 400, body: { error: "question_too_long", message: `question is read up to ${MAX_QUESTION} characters` } };
    const question = full.slice(0, MAX_QUESTION);
    if (!question) return { status: 400, body: { error: "missing_param", message: path === "/shift" ? "business is required" : "question is required" } };

    // /research is general; a spending-shift question, or one using the incident records' own parameters, reads them
    if (path === "/research" && !["incident_date", "as_of", "business"].some((p) => query.get(p)) && !isSpendingShift(data, full)) return { status: 200, body: await research(full) };

    const given = query.get("as_of");
    if (given && !day(given)) return { status: 400, body: { error: "bad_date", message: "as_of must be YYYY-MM-DD" } };
    const asOf = day(given) ?? writtenAsOf(question, sydneyDay(now()))?.date ?? null;
    const asked = focus(data, question) || question;
    const incidentDate = day(query.get("incident_date"));

    return { status: 200, body: { question, ...shift(data, asked, incidentDate, asOf, now(), asked) } };
  };
}
