import type { Headlines } from "./headlines.ts";
import { shift, type Data } from "./shift.ts";

export type Reply = { status: number; body: unknown };

const day = (v: string | null | undefined) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v)) ? v : null);

export function createApp(data: Data, headlines: Headlines, now: () => Date = () => new Date()) {
  return async function handle(path: string, query: URLSearchParams): Promise<Reply> {
    if (path === "/incidents") {
      return {
        status: 200,
        body: { checked_on: data.checked_on, incidents: data.incidents.map(({ id, business, incident_date, sector }) => ({ id, business, incident_date, sector })) },
      };
    }
    if (path !== "/shift" && path !== "/research") return { status: 404, body: { error: "not_found" } };

    const question = (query.get("question") ?? query.get("business") ?? query.get("query") ?? "").trim().slice(0, 500);
    if (!question) return { status: 400, body: { error: "missing_param", message: path === "/shift" ? "business is required" : "question is required" } };

    const given = query.get("as_of");
    if (given && !day(given)) return { status: 400, body: { error: "bad_date", message: "as_of must be YYYY-MM-DD" } };
    const asOf = day(given) ?? day(/\bas of (\d{4}-\d{2}-\d{2})/i.exec(question)?.[1]);
    const incidentDate = day(query.get("incident_date"));

    // in a free question the affected business is the first one with a record that is named
    const first = data.incidents
      .flatMap((i) => i.aliases.map((a) => ({ a, at: question.search(new RegExp(`\\b${a}\\b`, "i")) })))
      .filter((m) => m.at >= 0)
      .sort((x, y) => x.at - y.at)[0];
    const business = path === "/research" && first ? first.a : question;
    return { status: 200, body: { question, ...(await shift(data, business, incidentDate, asOf, headlines, now(), question)) } };
  };
}
