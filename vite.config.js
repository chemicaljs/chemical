import { svelte } from "@sveltejs/vite-plugin-svelte";
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import { ChemicalVitePlugin } from "./index.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".wasm": "application/wasm",
  ".woff2": "font/woff2",
};

function chiiPlugin() {
  const chobitsuPath = require.resolve("chobitsu");
  const chiiFrontEndDir = path.join(
    path.dirname(require.resolve("chii/package.json")),
    "public",
    "front_end",
  );
  let outDir = "dist";

  const serveFile = (filePath, res) => {
    if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
      res.statusCode = 404;
      res.end("Not found");
      return;
    }
    const ext = path.extname(filePath).toLowerCase();
    res.setHeader(
      "Content-Type",
      MIME_TYPES[ext] || "application/octet-stream",
    );
    fs.createReadStream(filePath).pipe(res);
  };

  const handler = (req, res, next) => {
    const urlPath = (req.url || "").split("?")[0];

    if (urlPath === "/chobitsu/chobitsu.js") {
      serveFile(chobitsuPath, res);
      return;
    }

    if (urlPath === "/chii" || urlPath.startsWith("/chii/")) {
      const rel = decodeURIComponent(
        urlPath.slice("/chii".length).replace(/^\/+/, ""),
      );
      const resolved = path.resolve(chiiFrontEndDir, rel || "chii_app.html");
      if (
        resolved !== chiiFrontEndDir &&
        !resolved.startsWith(chiiFrontEndDir + path.sep)
      ) {
        res.statusCode = 403;
        res.end("Forbidden");
        return;
      }
      serveFile(resolved, res);
      return;
    }

    next();
  };

  return {
    name: "chemical-chii",
    configResolved(config) {
      outDir = path.resolve(config.root, config.build.outDir);
    },
    configureServer(server) {
      server.middlewares.use(handler);
    },
    configurePreviewServer(server) {
      server.middlewares.use(handler);
    },
    closeBundle() {
      if (!fs.existsSync(outDir)) return;
      const destChobitsu = path.join(outDir, "chobitsu", "chobitsu.js");
      fs.mkdirSync(path.dirname(destChobitsu), { recursive: true });
      fs.copyFileSync(chobitsuPath, destChobitsu);
      fs.cpSync(chiiFrontEndDir, path.join(outDir, "chii"), {
        recursive: true,
      });
    },
  };
}

export default defineConfig({
  root: "dev",
  plugins: [ChemicalVitePlugin(), chiiPlugin(), svelte()],
  resolve: {
    alias: {
      "chemicaljs/Chemical": path.resolve(__dirname, "Chemical.svelte"),
      "chemicaljs/Frame": path.resolve(__dirname, "Frame.svelte"),
      "chemicaljs/Autocomplete": path.resolve(__dirname, "Autocomplete.svelte"),
      "chemicaljs/tabs": path.resolve(__dirname, "tabs/index.js"),
      "chemicaljs/searchEngines": path.resolve(__dirname, "searchEngines.js"),
      "chemicaljs/AdblockPlugin": path.resolve(__dirname, "AdblockPlugin.js"),
      "chemicaljs/extensions": path.resolve(
        __dirname,
        "extensions/ui/index.js",
      ),
      "chemicaljs/ExtensionsPlugin": path.resolve(
        __dirname,
        "ExtensionsPlugin.js",
      ),
      "chemicaljs/WebStorePlugin": path.resolve(__dirname, "WebStorePlugin.js"),
      "chemicaljs/InternalUrlsPlugin": path.resolve(
        __dirname,
        "InternalUrlsPlugin.js",
      ),
      "chemicaljs/ChiiPlugin": path.resolve(__dirname, "ChiiPlugin.js"),
      chemicaljs: path.resolve(__dirname, "index.js"),
    },
  },
});
