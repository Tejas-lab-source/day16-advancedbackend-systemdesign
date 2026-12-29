// Runs the same report on both sides and shows the measured database time.
import { useState } from "react";
import { errorText, get, type Report } from "./api";
import { Badge } from "./Badge";

const RUNS = 10;
const REPORTS = [
  { name: "sales-per-hour", label: "Sales per hour" },
  { name: "top-products", label: "Top products" },
  { name: "top-customers", label: "Top customers" },
];
interface Result { label: string; writeMs: number; readMs: number; same: boolean }

/** The middle value. One slow run cannot change it much, unlike an average. */
function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = sorted.length / 2;
  return sorted.length % 2 ? sorted[Math.floor(middle)]! : (sorted[middle - 1]! + sorted[middle]!) / 2;
}

async function compare({ name, label }: (typeof REPORTS)[number]): Promise<Result> {
  const writeTimes: number[] = [];
  const readTimes: number[] = [];
  let same = false;
  for (let i = 0; i < RUNS; i++) {
    const direct = await get<Report<unknown>>(`command-api/direct-reports/${name}`);
    const ready = await get<Report<unknown>>(`query-api/reports/${name}`);
    writeTimes.push(direct.ms);
    readTimes.push(ready.ms);
    same = JSON.stringify(direct.rows) === JSON.stringify(ready.rows);
  }
  return { label, writeMs: median(writeTimes), readMs: median(readTimes), same };
}

export function ComparisonPanel() {
  const [results, setResults] = useState<Result[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function run() {
    setBusy(true);
    setError("");
    setResults([]);
    try {
      for (const report of REPORTS) {
        const result = await compare(report);
        setResults((old) => [...old, result]);
      }
    } catch (e) {
      setError(errorText(e));
    }
    setBusy(false);
  }

  return (
    <div className="card">
      <h2>Same report, two ways
        <button className="right primary" onClick={run} disabled={busy}>{busy ? "Measuring…" : "Measure now"}</button>
      </h2>
      <table className="comparison">
        <thead><tr><th>Report</th><th>Write tables</th><th>Read model</th><th>Same answer?</th></tr></thead>
        <tbody>
          {REPORTS.map(({ label }) => {
            const result = results.find((r) => r.label === label);
            return (
              <tr key={label}>
                <td>{label}</td>
                <td className="number">{result ? `${result.writeMs.toFixed(1)} ms` : "–"}</td>
                <td className="number">{result ? `${result.readMs.toFixed(1)} ms` : "–"}</td>
                <td>{result ? (result.same ? <Badge tone="good">Yes</Badge> : <Badge tone="warning">Read side is behind</Badge>) : "–"}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <p className="label">Median of {RUNS} real runs each, measured in the API. The write tables have indexes too.</p>
      {error && <p className="error">{error}</p>}
    </div>
  );
}
