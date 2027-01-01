import { bootstrap } from "@mercuryworkshop/proxy-bootstrap";
import express from "express";
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import { createRequire } from "node:module";
import path from "node:path";

const require = createRequire(import.meta.url);
const CONFIG_PATH = "/chemical.json";

function resolveOptional(id) {
  try {
    return require.resolve(id);
  } catch {
    return null;
  }
}

const chobitsuPath = resolveOptional("chobitsu");
const chiiPackage = resolveOptional("chii/package.json");
const chiiDir = chiiPackage
  ? path.join(path.dirname(chiiPackage), "public", "front_end")
  : null;

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".avif": "image/avif",
  ".wasm": "application/wasm",
  ".woff2": "font/woff2",
};

function sendFile(res, filePath) {
  fs.stat(filePath, (err, stat) => {
    if (err || !stat.isFile()) {
      res.statusCode = 404;
      res.end("Not found");
      return;
    }
    const type = MIME_TYPES[path.extname(filePath).toLowerCase()];
    res.setHeader("Content-Type", type || "application/octet-stream");
    fs.createReadStream(filePath).pipe(res);
  });
}

function serveDevtools(pathname, res) {
  if (pathname === "/chobitsu/chobitsu.js" && chobitsuPath) {
    sendFile(res, chobitsuPath);
    return true;
  }
  if (!chiiDir || (pathname !== "/chii" && !pathname.startsWith("/chii/"))) {
    return false;
  }
  let rel;
  try {
    rel = decodeURIComponent(pathname.slice("/chii".length));
  } catch {
    rel = "";
  }
  const filePath = path.resolve(
    chiiDir,
    rel.replace(/^\/+/, "") || "chii_app.html",
  );
  if (!filePath.startsWith(chiiDir + path.sep)) {
    res.statusCode = 403;
    res.end("Forbidden");
    return true;
  }
  sendFile(res, filePath);
  return true;
}

function randomSegment() {
  return crypto.randomBytes(8).toString("hex");
}

function randomChunk(ext) {
  const n = Math.floor(Math.random() * 90000000) + 10000000;
  return `chunk-${n}.${ext}`;
}

function makeBootstrapConfig() {
  const scram = `/${randomSegment()}`;
  const ctrl = `/${randomSegment()}`;
  return {
    scramjetBundlePath: `${scram}/${randomChunk("js")}`,
    scramjetWasmPath: `${scram}/${randomChunk("wasm")}`,
    scramjetUtilsBundlePath: `${scram}/${randomChunk("js")}`,
    scramjetControllerApiPath: `${ctrl}/${randomChunk("js")}`,
    scramjetControllerInjectPath: `${ctrl}/${randomChunk("js")}`,
    scramjetControllerSwPath: `${ctrl}/${randomChunk("js")}`,
  };
}

async function createProxyHandlers() {
  const bootstrapConfig = makeBootstrapConfig();
  const { routeRequest, routeUpgrade } = await bootstrap(bootstrapConfig);
  const clientConfig = JSON.stringify({
    scramjetBundlePath: bootstrapConfig.scramjetBundlePath,
    scramjetControllerApiPath: bootstrapConfig.scramjetControllerApiPath,
    scramjetPath: bootstrapConfig.scramjetBundlePath,
    wasmPath: bootstrapConfig.scramjetWasmPath,
    injectPath: bootstrapConfig.scramjetControllerInjectPath,
  });

  function middleware(req, res, next) {
    const pathname = req.url?.split("?")[0] ?? "";

    if (pathname === CONFIG_PATH) {
      res.setHeader("Content-Type", "application/json; charset=utf-8");
      res.setHeader("Cache-Control", "no-store");
      res.end(clientConfig);
      return;
    }

    if (serveDevtools(pathname, res)) return;
    if (routeRequest(req, res)) return;
    next();
  }

  return { middleware, routeUpgrade, bootstrapConfig };
}

export class Chemical {
  constructor(options = {}) {
    this.port = options.port || 8000;
    this.staticDir = options.staticDir || "build";
    this.spaMode = options.spaMode || false;

    this.app = express();
    this.server = http.createServer(this.app);
  }

  async start() {
    const { middleware, routeUpgrade } = await createProxyHandlers();

    this.app.use(middleware);
    this.app.use(express.static(this.staticDir));

    if (this.spaMode) {
      const indexFile = path.resolve(
        process.cwd(),
        this.staticDir,
        "index.html",
      );
      this.app.use((req, res, next) => {
        if (req.method !== "GET") return next();
        res.sendFile(indexFile);
      });
    }

    this.server.on("upgrade", (req, socket, head) => {
      routeUpgrade(req, socket, head);
    });

    return new Promise((resolve) => {
      this.server.listen(this.port, () => {
        console.log(`Running on http://localhost:${this.port}`);
        resolve(this.server);
      });
    });
  }

  stop() {
    if (this.server) {
      this.server.close();
      console.log("Server stopped");
    }
  }
}

async function attachViteServer(server) {
  const { middleware, routeUpgrade } = await createProxyHandlers();
  server.middlewares.use(middleware);
  server.httpServer?.on("upgrade", (req, socket, head) => {
    routeUpgrade(req, socket, head);
  });
}

export const ChemicalVitePlugin = () => ({
  name: "chemical-vite-plugin",
  config() {
    return {
      optimizeDeps: {
        exclude: ["chemicaljs"],
        include: [
          "@mercuryworkshop/scramjet",
          "@mercuryworkshop/scramjet-controller",
          "@mercuryworkshop/scramjet-utils",
        ],
      },
    };
  },
  configureServer: attachViteServer,
  configurePreviewServer: attachViteServer,
});
