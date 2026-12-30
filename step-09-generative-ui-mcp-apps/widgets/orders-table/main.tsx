// Instruction 3: the smallest page that proves the whole path. It only counts the
// orders that the tool sent. Instruction 4 turns it into a real table.
import { createRoot } from "react-dom/client";
import { useWidget } from "../shared/use-widget";
import "../shared/style.css";

type Orders = { orders: unknown[] };

function OrdersTable() {
  const { data, error } = useWidget<Orders>("Stockroom orders table");
  if (error) return <p role="alert">{error}</p>;
  if (!data) return <p>Loading orders…</p>;
  return <p>The page works. The tool sent {data.orders.length} orders.</p>;
}

createRoot(document.getElementById("root")!).render(<OrdersTable />);
