// Builds each widget into ONE HTML file, with its script and styles inside. The AI app
// shows a widget in a sandbox that blocks files from other addresses, so a page that
// needed a second file would stay blank. Run it with:
//   npm run build:widgets        (it also runs by itself before dev, test and deploy)
import { statSync } from "node:fs";
import path from "node:path";
import react from "@vitejs/plugin-react";
import { build } from "vite";
import { viteSingleFile } from "vite-plugin-singlefile";

const WIDGETS = ["orders-table", "sales-chart", "order-form"];
const root = path.join(import.meta.dirname, "..", "widgets");

for (const name of WIDGETS) {
  const outDir = path.join(root, "dist", name);
  await build({
    configFile: false, // vite.config.ts builds the Worker, not the widgets
    root: path.join(root, name),
    logLevel: "warn",
    plugins: [react(), viteSingleFile()],
    build: { outDir, emptyOutDir: true },
  });
  console.log(`built ${name}: ${Math.round(statSync(path.join(outDir, "index.html")).size / 1024)} KB`);
}
