import { shortMoney, usePolling, whole, type CustomerRow, type Report } from "./api";
import { Freshness } from "./Badge";

export function CustomersTable({ stale }: { stale: boolean }) {
  const { data } = usePolling<Report<CustomerRow>>("query-api/reports/top-customers");
  return (
    <div className="card">
      <h2>Customer summary <Freshness stale={stale} /></h2>
      <table>
        <thead><tr><th>Customer</th><th>City</th><th className="number">Orders</th><th className="number">Cancelled</th><th className="number">Spent</th></tr></thead>
        <tbody>
          {data?.rows.slice(0, 5).map((c) => (
            <tr key={c.customerId}>
              <td>{c.name}</td><td>{c.city}</td>
              <td className="number">{whole(c.orders)}</td><td className="number">{whole(c.cancelled)}</td><td className="number">{shortMoney(c.spentCents)}</td>
            </tr>
          ))}
          {data?.rows.length === 0 && <tr><td colSpan={5}>No data. The read model is empty.</td></tr>}
        </tbody>
      </table>
    </div>
  );
}
