import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import path from "path";

const base = process.env.VITE_BASE ?? "/";

/**
 * Preloads the two Overpass font files every page uses (Latin, and Latin Extended for the rupee sign), so the
 * first paint already has them and text does not reflow when they arrive.
 */
function preloadFonts(): Plugin {
  return {
    name: "preload-fonts",
    apply: "build",
    transformIndexHtml: {
      order: "post",
      handler(_html, ctx) {
        const files = Object.keys(ctx.bundle ?? {}).filter((f) => /overpass-latin(-ext)?-wght-normal-[\w-]+\.woff2$/.test(f));
        return files.map((f) => ({
          tag: "link",
          attrs: { rel: "preload", href: `${base}${f}`, as: "font", type: "font/woff2", crossorigin: "" },
          injectTo: "head" as const,
        }));
      },
    },
  };
}

export default defineConfig({
  // "/" for the dev server and the Node build; "/EnerJee/" for the GitHub Pages build.
  base,
  plugins: [react(), preloadFonts()],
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
