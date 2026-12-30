// The sales chart. get_sales_summary opens it. The three buttons ask the AI app to call the
// same tool again with another grouping, and the same dates.
import { useState } from "react";
import { createRoot } from "react-dom/client";
import { rupees } from "../shared/format";
import { errorText, useWidget } from "../shared/use-widget";
import "../shared/style.css";
import "./style.css";

const GROUPS = [
  { groupBy: "month", title: "Month" },
  { groupBy: "product", title: "Product" },
  { groupBy: "customer", title: "Customer" },
] as const;
type GroupBy = (typeof GROUPS)[number]["groupBy"];
// Each row has its name under the group's own key, such as { month: "2026-07", revenue: 1200 }.
type Row = Record<string, string | number | null>;
type Summary = { groupBy: GroupBy; totalRevenue: number; totalOrders: number; rows: Row[]; moreRows: boolean };

function SalesChart() {
  const { app, data, input, error } = useWidget<Summary>("Stockroom sales chart");
  const [other, setOther] = useState<Summary | null>(null); // the answer to the last button
  const [loading, setLoading] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  if (error) return <p role="alert">{error}</p>;
  if (!app || !data) return <p role="status">Loading sales…</p>;

  const { groupBy, rows, totalRevenue, totalOrders, moreRows } = other ?? data;
  const longest = Math.max(1, ...rows.map((row) => Number(row.revenue)));
  const title = GROUPS.find((group) => group.groupBy === groupBy)!.title;
  const period = [input.from && `from ${input.from}`, input.to && `to ${input.to}`].filter(Boolean).join(" ");

  async function show(next: GroupBy) {
    setProblem(null);
    setLoading(true);
    try {
      const result = await app!.callServerTool({ name: "get_sales_summary", arguments: { ...input, groupBy: next } });
      const failed = errorText(result);
      if (failed) return setProblem(failed);
      setOther(result.structuredContent as Summary);
    } catch {
      setProblem("The sales couldn't be loaded. Please try again.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <main aria-busy={loading}>
      <nav aria-label="Group sales by">
        {GROUPS.map((group) => (
          <button key={group.groupBy} type="button" aria-pressed={group.groupBy === groupBy} disabled={loading} onClick={() => show(group.groupBy)}>
            {group.title}
          </button>
        ))}
        {/* A new grouping travels to the server and back, so say that something is happening. */}
        <span role="status">{loading ? "Loading…" : ""}</span>
      </nav>
      {problem && <p role="alert">{problem}</p>}
      {rows.length === 0 ? (
        <p>No sales {period || "yet"}. Try other dates.</p>
      ) : (
        // A table, so that a screen reader reads each name with its amount. Every bar has
        // its number beside it, so the length and the colour are never the only sign.
        <table>
          <caption>
            Sales by {title.toLowerCase()} {period}
            <span>
              {rupees(totalRevenue)} from {totalOrders} orders in all
            </span>
          </caption>
          <thead className="hidden">
            <tr>
              <th>{title}</th>
              <th>Revenue</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row, n) => (
              <tr key={n}>
                <th scope="row">{row[groupBy]}</th>
                <td>
                  <div className="line">
                    <span className="bar" style={{ flexGrow: Number(row.revenue) / longest }} />
                    <span className="amount">{rupees(Number(row.revenue))}</span>
                    {/* Keeps every row's scale the same: bar + rest always make one whole. */}
                    <span style={{ flexGrow: 1 - Number(row.revenue) / longest }} />
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {moreRows && <p className="note">Only the {groupBy === "month" ? "first" : "biggest"} {rows.length} are shown. The total counts all of them.</p>}
    </main>
  );
}

createRoot(document.getElementById("root")!).render(<SalesChart />);
