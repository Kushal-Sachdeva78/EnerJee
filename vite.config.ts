import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import path from "path";

export default defineConfig({
  // "/" for the dev server and the Node build; "/EnerJee/" for the GitHub Pages build.
  base: process.env.VITE_BASE ?? "/",
  plugins: [react()],
  resolve: {
    alias: {
      "@": path.resolve(import.meta.dirname, "client", "src"),
      "@shared": path.resolve(import.meta.dirname, "shared"),
    },
  },
  root: path.resolve(import.meta.dirname, "client"),
  worker: { format: "es" },
  // Pre-bundle the heavy libraries at start-up. Several are imported lazily; without this the dev
  // server discovers them on first visit and reloads the page, which makes the first load slow.
  optimizeDeps: {
    include: [
      "maplibre-gl", "three", "animejs", "motion/react", "recharts", "katex", "highs",
      "d3-array", "d3-scale", "d3-shape", "wouter", "@tanstack/react-query", "lucide-react",
    ],
  },
  build: {
    outDir: path.resolve(import.meta.dirname, "dist/public"),
    emptyOutDir: true,
    chunkSizeWarningLimit: 1500,
  },
  server: {
    fs: {
      strict: true,
      deny: ["**/.*"],
    },
  },
});
