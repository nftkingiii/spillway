/** Refetches every cited page and checks each quote is still there word for word. PDFs need pdftotext. */
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { htmlText, normalise } from "../src/text.ts";

const data = JSON.parse(readFileSync(new URL("../data/incidents.json", import.meta.url), "utf8"));
const pages = new Map<string, Promise<string>>();

async function load(url: string): Promise<string> {
  const res = await fetch(url, { headers: { "user-agent": "Mozilla/5.0 (compatible; spillway/0.1)" }, signal: AbortSignal.timeout(30_000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  if (!/pdf/.test(res.headers.get("content-type") ?? "")) return htmlText(await res.text());
  const file = join(mkdtempSync(join(tmpdir(), "spillway-")), "doc.pdf");
  writeFileSync(file, Buffer.from(await res.arrayBuffer()));
  // footnote markers sit straight after figures in the extracted text, so only the quote itself is matched
  return normalise(execFileSync("pdftotext", ["-q", file, "-"], { encoding: "utf8" }));
}

let failed = 0;
for (const incident of data.incidents) {
  for (const item of incident.evidence) {
    if (!pages.has(item.url)) pages.set(item.url, load(item.url));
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
