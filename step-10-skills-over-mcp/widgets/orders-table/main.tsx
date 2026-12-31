// The orders table. list_orders opens it and sends the first orders. "Next" shows ten more:
// from the orders already here, or else by asking the AI app to call list_orders again.
import { useState } from "react";
import { createRoot } from "react-dom/client";
import { rupees } from "../shared/format";
import { errorText, useWidget } from "../shared/use-widget";
import "../shared/style.css";
import "./style.css";

type Order = { order_id: number; order_date: string; customer: string; city: string; products: number; total: number };
type Orders = { orders: Order[]; nextCursor: string | null };

const ROWS = 10; // Fozia's decision in WIDGETS.md

const COLUMNS = [
  { key: "order_id", title: "Order", number: true },
  { key: "order_date", title: "Date", number: false },
  { key: "customer", title: "Customer", number: false },
  { key: "city", title: "City", number: false },
  { key: "products", title: "Products", number: true },
  { key: "total", title: "Total", number: true },
] as const satisfies { key: keyof Order; title: string; number: boolean }[];
type Column = (typeof COLUMNS)[number];
type Sort = { key: Column["key"]; down: boolean };

function sorted(orders: Order[], sort: Sort | null): Order[] {
  if (!sort) return orders; // as the server sent them: newest first
  const direction = sort.down ? -1 : 1;
  return [...orders].sort((a, b) => {
    const [x, y] = [a[sort.key], b[sort.key]];
    return direction * (typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y)));
  });
}

function OrdersTable() {
  const { app, data, input, error } = useWidget<Orders>("Stockroom orders table");
  const [more, setMore] = useState<Orders | null>(null); // everything loaded so far, after the first Next that needed the server
  const [page, setPage] = useState(0);
  const [sort, setSort] = useState<Sort | null>(null);
  const [loading, setLoading] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  if (error) return <p role="alert">{error}</p>;
  if (!app || !data) return <p role="status">Loading orders…</p>;
  if (data.orders.length === 0) return <p>No orders match. Try other dates or another name.</p>;

  const { orders, nextCursor } = more ?? data;
  const first = page * ROWS;
  const rows = sorted(orders, sort).slice(first, first + ROWS);
  const hasNext = first + ROWS < orders.length || nextCursor !== null;

  async function next() {
    setProblem(null);
    if (first + ROWS < orders.length || !nextCursor) return setPage(page + 1);
    setLoading(true);
    try {
      // The page never calls the server itself. The AI app makes this call with the signed-in
      // person's token, so the server checks the company again, as for the model's own calls.
      const result = await app!.callServerTool({ name: "list_orders", arguments: { ...input, cursor: nextCursor } });
      const failed = errorText(result);
      if (failed) return setProblem(failed);
      const answer = result.structuredContent as Orders;
      setMore({ orders: [...orders, ...answer.orders], nextCursor: answer.nextCursor });
      setPage(page + 1);
    } catch {
      setProblem("The next orders couldn't be loaded. Please try again.");
    } finally {
      setLoading(false);
    }
  }

  function sortBy(key: Column["key"]) {
    setSort(sort?.key === key ? { key, down: !sort.down } : { key, down: false });
    setPage(0);
  }

  return (
    <main>
      <table>
        <caption>Orders</caption>
        <thead>
          <tr>
            {COLUMNS.map(({ key, title, number }) => (
              <th key={key} className={`${key} ${number ? "number" : ""}`} aria-sort={sort?.key !== key ? "none" : sort.down ? "descending" : "ascending"}>
                <button type="button" onClick={() => sortBy(key)}>
                  {title}
                  <span aria-hidden="true">{sort?.key !== key ? "" : sort.down ? " ↓" : " ↑"}</span>
                </button>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {/* React writes a name as text, so a customer called "<img …>" stays harmless. */}
          {rows.map((order) => (
            <tr key={order.order_id}>
              <td className="number">{order.order_id}</td>
              <td className="date">{order.order_date}</td>
              <td>{order.customer}</td>
              <td className="city">{order.city}</td>
              <td className="number products">{order.products}</td>
              <td className="number">{rupees(order.total)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {problem && <p role="alert">{problem}</p>}
      <footer>
        <span role="status">
          {loading ? "Loading more orders…" : `Orders ${first + 1} to ${first + rows.length} of ${orders.length}${nextCursor ? " loaded, and there are more" : ""}`}
        </span>
        <button type="button" onClick={() => setPage(page - 1)} disabled={page === 0 || loading}>
          Back
        </button>
        <button type="button" onClick={next} disabled={!hasNext || loading}>
          Next
        </button>
      </footer>
    </main>
  );
}

createRoot(document.getElementById("root")!).render(<OrdersTable />);
