import { svelte } from "@sveltejs/vite-plugin-svelte";
import { defineConfig } from "vite";
import { ChemicalVitePlugin } from "./index.js";

export default defineConfig({
  root: "dev",
  plugins: [ChemicalVitePlugin(), svelte()],
  build: {
    outDir: "../build",
    emptyOutDir: true,
  },
});
