// Vite config: cf builds and runs this Worker with Cloudflare's Vite plugin,
// which reads cloudflare.config.ts for the Worker's name and bindings.
import { cloudflare } from "@cloudflare/vite-plugin";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [cloudflare()],
});
