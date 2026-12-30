// The order form. open_order_form opens it with the company's customers and products.
// Fozia's decision in WIDGETS.md: first a summary to check, and only then Save.
import { useRef, useState, type FormEvent } from "react";
import { createRoot } from "react-dom/client";
import { rupees } from "../shared/format";
import { errorText, useWidget } from "../shared/use-widget";
import "../shared/style.css";
import "./style.css";

type Lists = { customers: { name: string; city: string }[]; products: { name: string; price: number }[]; moreRows: boolean };
type Line = { product: string; quantity: string }; // quantity stays text while the person types
type Saved = { order_id: number; order_date: string; customer: string; total: number };

const EMPTY: Line = { product: "", quantity: "1" };
const MOST_LINES = 20; // create_order's own limits
const MOST_OF_ONE = 10_000;

function OrderForm() {
  const { app, data, error } = useWidget<Lists>("Stockroom order form");
  const [customer, setCustomer] = useState("");
  const [lines, setLines] = useState<Line[]>([EMPTY]);
  const [checking, setChecking] = useState(false); // true while the summary is shown
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState<Saved | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const busy = useRef(false);

  if (error) return <p role="alert">{error}</p>;
  if (!app || !data) return <p role="status">Loading the form…</p>;

  const priceOf = (product: string) => data.products.find((p) => p.name === product)?.price ?? 0;
  const total = lines.reduce((sum, line) => sum + priceOf(line.product) * Number(line.quantity), 0);
  const change = (n: number, part: Partial<Line>) => setLines(lines.map((line, i) => (i === n ? { ...line, ...part } : line)));

  function check(event: FormEvent) {
    event.preventDefault(); // the browser has already refused empty boxes and wrong numbers
    if (new Set(lines.map((line) => line.product)).size < lines.length) {
      return setProblem("A product is on the list twice. Keep one line and put the full amount in it.");
    }
    setProblem(null);
    setChecking(true);
  }

  async function save() {
    // The button is off while saving, but two very fast clicks can arrive before the page
    // is drawn again. This stops the second one, so one press makes one order.
    if (busy.current) return;
    busy.current = true;
    setSaving(true);
    try {
      // The page asks the AI app, and the app calls the tool with the person's token. Only
      // names and quantities go: the server knows the company and sets the prices itself.
      const items = lines.map(({ product, quantity }) => ({ product, quantity: Number(quantity) }));
      const result = await app!.callServerTool({ name: "create_order", arguments: { customer, items } });
      const failed = errorText(result);
      if (failed) {
        setProblem(failed);
        return setChecking(false);
      }
      const order = result.structuredContent as Saved;
      setSaved(order);
      // Tell the model, or it won't know that the order exists and may record it again.
      if (app!.getHostCapabilities()?.updateModelContext) {
        const text = `The user saved order ${order.order_id} with the order form (total ${order.total} PKR). Don't record it again.`;
        await app!.updateModelContext({ content: [{ type: "text", text }] }).catch(() => {});
      }
    } catch {
      // The answer got lost, so the order may or may not be there. Never just try again.
      setProblem("There was no answer, so the order may have been saved. Ask in the chat for the newest orders before you save again.");
      setChecking(false);
    } finally {
      busy.current = false;
      setSaving(false);
    }
  }

  if (saved) {
    return (
      <main role="status">
        <h1>Order {saved.order_id} is saved</h1>
        <p>
          {saved.customer}, {saved.order_date}, total {rupees(saved.total)}
        </p>
      </main>
    );
  }

  if (checking) {
    return (
      <main>
        <h1>Check the order</h1>
        <p>Customer: {customer}</p>
        <table>
          <thead>
            <tr>
              <th>Product</th>
              <th className="number">Quantity</th>
              <th className="number">Price</th>
              <th className="number">Amount</th>
            </tr>
          </thead>
          <tbody>
            {lines.map(({ product, quantity }) => (
              <tr key={product}>
                <td>{product}</td>
                <td className="number">{Number(quantity)}</td>
                <td className="number">{rupees(priceOf(product))}</td>
                <td className="number">{rupees(priceOf(product) * Number(quantity))}</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <th colSpan={3}>Total</th>
              <td className="number">{rupees(total)}</td>
            </tr>
          </tfoot>
        </table>
        <p className="note">Nothing is saved yet. A saved order can't be changed here.</p>
        <footer>
          <button type="button" onClick={() => setChecking(false)} disabled={saving}>
            Change
          </button>
          <button type="button" className="main" onClick={save} disabled={saving}>
            {saving ? "Saving…" : "Save order"}
          </button>
        </footer>
      </main>
    );
  }

  return (
    <form onSubmit={check}>
      <h1>New order</h1>
      {problem && <p role="alert">{problem}</p>}
      <label>
        Customer
        <select required value={customer} onChange={(e) => setCustomer(e.target.value)}>
          <option value="">Choose a customer</option>
          {data.customers.map(({ name, city }, n) => (
            <option key={n} value={name}>
              {name} ({city})
            </option>
          ))}
        </select>
      </label>
      {lines.map((line, n) => (
        <div className="item" key={n}>
          <label>
            Product
            <select required value={line.product} onChange={(e) => change(n, { product: e.target.value })}>
              <option value="">Choose a product</option>
              {data.products.map(({ name, price }, i) => (
                <option key={i} value={name}>
                  {name}, {rupees(price)}
                </option>
              ))}
            </select>
          </label>
          <label className="quantity">
            Quantity
            <input type="number" required min={1} max={MOST_OF_ONE} step={1} value={line.quantity} onChange={(e) => change(n, { quantity: e.target.value })} />
          </label>
          <button type="button" aria-label={`Remove line ${n + 1}`} disabled={lines.length === 1} onClick={() => setLines(lines.filter((_, i) => i !== n))}>
            Remove
          </button>
        </div>
      ))}
      {data.moreRows && <p className="note">These lists are cut short. If a name is missing, ask for the order in the chat.</p>}
      <footer>
        <button type="button" disabled={lines.length >= MOST_LINES} onClick={() => setLines([...lines, EMPTY])}>
          Add a product
        </button>
        <button type="submit" className="main">
          Check the order
        </button>
      </footer>
    </form>
  );
}

createRoot(document.getElementById("root")!).render(<OrderForm />);
