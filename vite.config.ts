import path from "node:path"
import { defineConfig } from "vite"
import react from "@vitejs/plugin-react"
import tailwindcss from "@tailwindcss/vite"
import { tanstackStart } from "@tanstack/react-start/plugin/vite"
import { nitro } from "nitro/vite"

export default defineConfig({
  plugins: [
    tanstackStart({
      router: {
        // Route-level code splitting: each route's component loads
        // on navigation (preloaded on intent), not in first paint.
        // @ts-expect-error start-plugin-core types lag router-generator, which requires this name
        autoCodeSplitting: true,
      },
    }),
    nitro({
      preset: "bun",
      serverDir: "./server",
      experimental: { openAPI: true },
      openAPI: {
        production: "runtime",
        meta: { title: "Confucius API", description: "Agents: read GET /api/guide first. It is the full manual.", version: "1.0.0" },
      },
    }),
    react(),
    tailwindcss(),
  ],
  server: { allowedHosts: ["confucius.justinwhite.dev"] },
  resolve: {
    alias: { "@": path.resolve(import.meta.dirname, "./src") },
    // Bun's isolated layout otherwise bundles two copies of these.
    dedupe: ["react", "react-dom", "@tanstack/react-router", "@tanstack/router-core", "@tanstack/react-query", "@tanstack/query-core"],
  },
})
