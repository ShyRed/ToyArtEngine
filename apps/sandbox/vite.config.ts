/**
 * Vite config for the sandbox app. Runs under Deno (`deno task dev` / `deno task build`).
 * The Deno plugin resolves the workspace's `@toyart/*` packages and import-map entries.
 */
import { defineConfig } from "vite";
import deno from "@deno/vite-plugin";

export default defineConfig({
  plugins: [deno()],
  // Keep the dependency cache inside the (git-ignored) root node_modules folder.
  cacheDir: "../../node_modules/.vite/sandbox",
  server: {
    // The C# dev host proxies to this port (see server/hosts/ToyArtEngine.DevHost).
    port: 5173,
    strictPort: true,
  },
  build: {
    outDir: "dist",
    emptyOutDir: true,
    target: "es2022",
  },
});
