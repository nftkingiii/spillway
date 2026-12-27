/** Refetches every cited page and checks each quote is still there word for word. PDFs need pdftotext. */
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { htmlText, normalise } from "../src/text.ts";

const data = JSON.parse(readFileSync(new URL("../data/incidents.json", import.meta.url), "utf8"));
const pages = new Map<string, Promise<string>>();

const get = (url: string) => fetch(url, { headers: { "user-agent": "Mozilla/5.0 (compatible; spillway/0.1)" }, signal: AbortSignal.timeout(15_000) });

async function load(url: string): Promise<string> {
  // a dropped connection is tried twice more; an answer from the site, even a refusal, is taken as it is
  const res = await get(url).catch(() => get(url)).catch(() => get(url));
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  if (!/pdf/.test(res.headers.get("content-type") ?? "")) return htmlText(await res.text());
  const file = join(mkdtempSync(join(tmpdir(), "spillway-")), "doc.pdf");
  writeFileSync(file, Buffer.from(await res.arrayBuffer()));
  // footnote markers sit straight after figures in the extracted text, so only the quote itself is matched
  return normalise(execFileSync("pdftotext", ["-q", file, "-"], { encoding: "utf8" }));
}

for (const incident of data.incidents) for (const { url } of incident.evidence) if (!pages.has(url)) {
  pages.set(url, load(url));
  pages.get(url)!.catch(() => {}); // reported against each quote below
}

let failed = 0;
for (const incident of data.incidents) {
  for (const item of incident.evidence) {
    let result = "ok";
    try {
      if (!(await pages.get(item.url)!).includes(normalise(item.quote))) result = "QUOTE NOT FOUND";
    } catch (e) {
      result = `FETCH FAILED: ${(e as Error).message}`;
    }
    if (result !== "ok") failed++;
    console.log(`${result.padEnd(16)} ${incident.id} ${item.id}`);
  }
}
console.log(failed ? `${failed} quote(s) not verified` : "all quotes verified");
process.exitCode = failed ? 1 : 0;
