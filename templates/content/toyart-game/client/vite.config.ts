/**
 * Vite config of the client. Runs under Deno (`deno task dev:vite` / `deno task build`; `dotnet run`
 * starts the dev server itself and proxies it).
 *
 * `toyartVite()` is every plugin the Game needs: Deno resolution of `deno.json` imports, the
 * content plugin (serves `content/` at `/content/` with hot reload in dev, copies the manifest and
 * the files it lists into `dist/content/` on build) and the plugin that lets the page run on Vite
 * alone, without the Game server.
 */
import { defineConfig } from "vite";
import { toyartVite } from "@toyart/engine/vite";

export default defineConfig({
  plugins: toyartVite(),
  server: {
    // The Game server's Dev Proxy forwards to this port (Server/appsettings.Development.json).
    port: 5173,
    strictPort: true,
  },
  build: {
    // `dotnet publish` embeds this folder in the server binary.
    outDir: "dist",
    emptyOutDir: true,
    target: "es2022",
    // The physics engine is one large chunk (inlined WASM, about 4.3 MB) loaded on demand.
    chunkSizeWarningLimit: 4500,
  },
});
