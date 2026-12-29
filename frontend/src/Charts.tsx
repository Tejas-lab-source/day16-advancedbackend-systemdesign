// Both charts read ready-made rows from the query API. No adding up happens in the browser.
import { Bar, BarChart, CartesianGrid, LabelList, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { money, shortMoney, usePolling, whole, type HourRow, type ProductRow, type Report } from "./api";
import { Freshness } from "./Badge";

const tick = { fill: "var(--muted)", fontSize: 15 };
const hourLabel = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)} ${iso.slice(11, 13)}:00`;

export function SalesChart({ stale, dataAsOf }: { stale: boolean; dataAsOf?: string | null }) {
  const { data } = usePolling<Report<HourRow>>("query-api/reports/sales-per-hour");
  return (
    <div className="card">
      <h2>Sales per hour <Freshness stale={stale} />
        <span className="label right">Data as of {dataAsOf ? `${dataAsOf.slice(11, 19)} UTC` : "–"}</span>
      </h2>
      <ResponsiveContainer width="100%" height={230}>
        <BarChart data={data?.rows ?? []} margin={{ top: 8, right: 4, bottom: 0, left: 0 }}>
          <CartesianGrid vertical={false} stroke="var(--grid)" />
          <XAxis dataKey="hour" tick={tick} tickFormatter={hourLabel} minTickGap={50} tickLine={false} stroke="var(--axis)" />
          <YAxis width={64} tick={tick} tickCount={4} tickFormatter={shortMoney} axisLine={false} tickLine={false} />
          <Tooltip isAnimationActive={false} cursor={{ fill: "var(--grid)" }} content={({ active, payload }) => {
            const row = payload?.[0]?.payload as HourRow | undefined;
            return active && row ? (
              <div className="tooltip"><b>{hourLabel(row.hour)} UTC</b><br />{money(row.revenueCents)}<br />{whole(row.orders)} orders, {whole(row.cancelled)} cancelled</div>
            ) : null;
          }} />
          <Bar dataKey="revenueCents" fill="var(--series)" maxBarSize={24} radius={[4, 4, 0, 0]} isAnimationActive={false} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

export function ProductsChart({ stale }: { stale: boolean }) {
  const { data } = usePolling<Report<ProductRow>>("query-api/reports/top-products");
  return (
    <div className="card">
      <h2>Top products by sales <Freshness stale={stale} /></h2>
      <ResponsiveContainer width="100%" height={230}>
        <BarChart layout="vertical" data={data?.rows ?? []} margin={{ top: 0, right: 70, bottom: 0, left: 0 }}>
          <XAxis type="number" hide domain={[0, "dataMax"]} />
          <YAxis type="category" dataKey="name" tick={tick} width={190} interval={0} axisLine={false} tickLine={false} />
          <Tooltip isAnimationActive={false} cursor={{ fill: "var(--grid)" }} content={({ active, payload }) => {
            const row = payload?.[0]?.payload as ProductRow | undefined;
            return active && row ? <div className="tooltip"><b>{row.name}</b> ({row.category})<br />{money(row.revenueCents)}<br />{whole(row.units)} units</div> : null;
          }} />
          <Bar dataKey="revenueCents" fill="var(--series)" maxBarSize={18} radius={[0, 4, 4, 0]} isAnimationActive={false}>
            <LabelList dataKey="revenueCents" position="right" formatter={(value) => shortMoney(Number(value))} />
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
