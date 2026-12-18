import path from "node:path"
import { defineConfig } from "vite"
import react from "@vitejs/plugin-react"
import tailwindcss from "@tailwindcss/vite"
import { tanstackStart } from "@tanstack/react-start/plugin/vite"
import { nitro } from "nitro/vite"

export default defineConfig({
  plugins: [
    tanstackStart(),
    nitro({ preset: "bun" }),
    react(),
    tailwindcss(),
  ],
  server: { allowedHosts: ["confucius.justinwhite.dev"] },
  resolve: {
    alias: { "@": path.resolve(import.meta.dirname, "./src") },
  },
})
