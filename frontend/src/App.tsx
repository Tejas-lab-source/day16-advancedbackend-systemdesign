import { useEffect, useState } from "react";
import { usePolling, type ProjectorStatus, type Totals } from "./api";
import { ProductsChart, SalesChart } from "./Charts";
import { ComparisonPanel } from "./ComparisonPanel";
import { CustomersTable } from "./CustomersTable";
import { FlowPanel } from "./FlowPanel";
import { OrderPanel } from "./OrderPanel";

const systemTheme = () => (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");

export function App() {
  const [theme, setTheme] = useState(() => localStorage.getItem("theme") ?? systemTheme());
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem("theme", theme);
  }, [theme]);

  const projector = usePolling<ProjectorStatus>("projector/status", 500);
  const readTotals = usePolling<Totals>("query-api/totals", 500);
  // During normal live traffic a few events are always on the way. That is not worth a warning.
  const stale = projector.down || projector.data?.state === "paused" || (projector.data?.lag.seconds ?? 0) > 2;

  return (
    <main>
      <header>
        <h1>CQRS <span>Analytics Query System</span></h1>
        <span className="note">All data is simulated</span>
        <button onClick={() => setTheme(theme === "dark" ? "light" : "dark")}>{theme === "dark" ? "Light mode" : "Dark mode"}</button>
      </header>
      <FlowPanel projector={projector} readTotals={readTotals.data} stale={stale} />
      <div className="row charts">
        <SalesChart stale={stale} dataAsOf={readTotals.data?.dataAsOf} />
        <ProductsChart stale={stale} />
      </div>
      <div className="row bottom">
        <ComparisonPanel />
        <OrderPanel />
        <CustomersTable stale={stale} />
      </div>
    </main>
  );
}
