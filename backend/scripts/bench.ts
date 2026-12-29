// Measures the same report on both sides. Prints a Markdown table.
import { REPORT_NAMES } from "../src/shared/reports.ts";
import { get, post } from "./api.ts";

const RUNS = 50;
const WARM_UP = 5; // the first runs fill the caches of both databases and are not counted

const percentile = (sorted: number[], p: number) => sorted[Math.ceil(sorted.length * p) - 1]!.toFixed(2);

async function measure(path: string): Promise<{ median: string; p95: string }> {
  const times: number[] = [];
  for (let i = 0; i < RUNS + WARM_UP; i++) {
    const { ms } = await get<{ ms: number }>(path);
    if (i >= WARM_UP) times.push(ms);
  }
  times.sort((a, b) => a - b);
  return { median: percentile(times, 0.5), p95: percentile(times, 0.95) };
}

await post("/loadgen/stop");
const { orders, cancelled } = await get<{ orders: number; cancelled: number }>("/command-api/totals");
console.log(`${orders + cancelled} simulated orders, ${RUNS} runs per report, no other traffic, times in ms\n`);
console.log("| Report | Write tables (median / p95) | Read model (median / p95) |");
console.log("|---|---|---|");
for (const name of REPORT_NAMES) {
  const direct = await measure(`/command-api/direct-reports/${name}`);
  const ready = await measure(`/query-api/reports/${name}`);
  console.log(`| ${name} | ${direct.median} / ${direct.p95} | ${ready.median} / ${ready.p95} |`);
}
