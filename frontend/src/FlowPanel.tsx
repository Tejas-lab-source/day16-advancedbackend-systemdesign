// The top row: write side -> projector -> read side, with the lag meter in the middle.
import { useEffect, useState } from "react";
import { Area, AreaChart, ResponsiveContainer, Tooltip, YAxis } from "recharts";
import { errorText, post, usePolling, whole, type LoadStatus, type ProjectorStatus, type Totals } from "./api";
import { Badge, Freshness } from "./Badge";

const HISTORY_POINTS = 180; // one point every 0.5 s = the last 90 seconds
const METER_FULL_SECONDS = 60;

interface Props {
  projector: { data: ProjectorStatus | null; down: boolean };
  readTotals: Totals | null;
  stale: boolean;
}

export function FlowPanel({ projector, readTotals, stale }: Props) {
  const writeTotals = usePolling<Totals>("command-api/totals", 500);
  const load = usePolling<LoadStatus>("loadgen/status");
  const [error, setError] = useState("");
  const send = (path: string) => () => { setError(""); post(path).catch((e) => setError(errorText(e))); };

  return (
    <section className="flow">
      <div className="card">
        <h2>Write side</h2>
        <p className="big">{writeTotals.data ? whole(writeTotals.data.orders) : "–"}</p>
        <p className="label">active orders in the normalised tables</p>
        <div className="buttons">
          {load.down
            ? <span className="label">Creating simulated history…</span>
            : <button onClick={send(load.data?.running ? "loadgen/stop" : "loadgen/start")}>
                {load.data?.running ? "Stop customers" : `Start customers (${load.data?.ordersPerSecond ?? 0}/s)`}
              </button>}
        </div>
      </div>
      <Arrow label="outbox" moving={!projector.down && projector.data?.state === "running"} />
      <LagCard projector={projector} send={send} error={error} />
      <Arrow label="update" moving={!projector.down && projector.data?.state === "running"} />
      <div className="card">
        <h2>Read side <Freshness stale={stale} /></h2>
        <p className="big">{readTotals ? whole(readTotals.orders) : "–"}</p>
        <p className="label">active orders in the ready-made views</p>
        <div className="buttons">
          <button className="danger" onClick={send("projector/delete-read-model")}>Delete read model</button>
        </div>
      </div>
    </section>
  );
}

function Arrow({ label, moving }: { label: string; moving: boolean }) {
  return <div className={`arrow ${moving ? "" : "stopped"}`}><span>{label}</span><b aria-hidden>{moving ? "→" : "✕"}</b></div>;
}

function LagCard({ projector, send, error }: Pick<Props, "projector"> & { send: (path: string) => () => void; error: string }) {
  const { data, down } = projector;
  const [history, setHistory] = useState<{ events: number }[]>([]);
  useEffect(() => {
    if (data) setHistory((old) => [...old, { events: data.lag.events }].slice(-HISTORY_POINTS));
  }, [data]);

  const seconds = data?.lag.seconds ?? 0;
  const paused = data?.state === "paused";
  const level = seconds > 10 ? "critical" : seconds > 2 ? "warning" : "good";

  return (
    <div className="card lag">
      <div>
        <h2>Projection lag {statusBadge(data, down)}</h2>
        <p className="big">{down ? "?" : whole(data?.lag.events ?? 0)} <small>events waiting</small></p>
        <div className="meter" role="meter" aria-label="Seconds behind" aria-valuemin={0} aria-valuemax={METER_FULL_SECONDS} aria-valuenow={Math.min(seconds, METER_FULL_SECONDS)}>
          <div className={level} style={{ width: `${Math.min(100, (seconds / METER_FULL_SECONDS) * 100)}%` }} />
        </div>
        <p className="label">{down ? "The projector is not running" : `${seconds.toFixed(1)} s behind (full bar = ${METER_FULL_SECONDS} s)`}</p>
        <div className="buttons">
          <button className="primary" disabled={down} onClick={send(paused ? "projector/resume" : "projector/pause")}>
            {!paused ? "Pause projector" : data?.rebuilding ? "Rebuild read model" : "Resume projector"}
          </button>
          {data?.lastRebuild && !paused && !data.rebuilding &&
            <span className="label">Last rebuild: {whole(data.lastRebuild.events)} events in {data.lastRebuild.seconds} s</span>}
          {error && <span className="error">{error}</span>}
        </div>
      </div>
      <figure>
        <figcaption>Events waiting, last 90 seconds</figcaption>
        <ResponsiveContainer width="100%" height={150}>
          <AreaChart data={history} margin={{ top: 8, right: 4, bottom: 0, left: 0 }}>
            <YAxis width={58} tick={{ fill: "var(--muted)", fontSize: 15 }} tickCount={3} allowDecimals={false} domain={[0, (max: number) => Math.max(max, 10)]} tickFormatter={(n: number) => (n < 10_000 ? whole(n) : `${Math.round(n / 1000)}K`)} />
            <Tooltip isAnimationActive={false} labelFormatter={() => ""} formatter={(value) => [whole(Number(value)), "events waiting"]} />
            <Area dataKey="events" stroke="var(--lag)" fill="var(--lag)" fillOpacity={0.12} strokeWidth={2} isAnimationActive={false} />
          </AreaChart>
        </ResponsiveContainer>
      </figure>
    </div>
  );
}

function statusBadge(data: ProjectorStatus | null, down: boolean) {
  if (down) return <Badge tone="critical">Projector offline</Badge>;
  if (!data) return null;
  if (data.state === "paused") return <Badge tone="warning">{data.rebuilding ? "Read model deleted" : "Projector paused"}</Badge>;
  if (data.rebuilding) return <Badge tone="warning">Rebuilding</Badge>;
  return data.lag.seconds > 2 ? <Badge tone="warning">Catching up</Badge> : <Badge tone="good">Projector running</Badge>;
}
