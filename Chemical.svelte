<script>
  import { ChiiPlugin } from "./ChiiPlugin.js";
  import { InternalUrlsPlugin } from "./InternalUrlsPlugin.js";

  let {
    transport = $bindable("epoxy"),
    wisp = $bindable(
      typeof location !== "undefined"
        ? (location.protocol === "https:" ? "wss" : "ws") +
            "://" +
            location.host +
            "/wisp/"
        : "",
    ),
    ready = $bindable(false),
    onready = undefined,
    plugins: defaultPlugins = [],
    adblock: defaultAdblock = undefined,
    extensions: extensionsProp = false,
  } = $props();

  export const plugins = { InternalUrlsPlugin, ChiiPlugin };

  let controller;
  let scriptsPromise = null;
  let configPromise = null;
  let initStarted = false;
  let currentTransport = transport;
  let currentWisp = wisp;
  let extensionsPlugin = $state(null);
  let tabsAdapter = null;
  let bootPromise = null;

  const transports = {
    epoxy: () => import("@mercuryworkshop/epoxy-transport"),
    libcurl: () => import("@mercuryworkshop/libcurl-transport"),
  };

  async function createTransport(kind = transport, wispUrl = wisp) {
    if (!transports[kind]) throw new Error(`Invalid transport: ${kind}`);
    const { default: Transport } = await transports[kind]();
    const instance = new Transport({ wisp: wispUrl });
    await instance.init();
    return instance;
  }

  async function loadConfig() {
    if (configPromise) return configPromise;
    configPromise = (async () => {
      const res = await globalThis.fetch("/chemical.json", { cache: "no-store" });
      if (!res.ok) {
        throw new Error(`Failed to load Chemical config (${res.status})`);
      }
      return res.json();
    })().catch((err) => {
      configPromise = null;
      throw err;
    });
    return configPromise;
  }

  function loadScript(src) {
    return new Promise((resolve, reject) => {
      const selector = `script[data-chemical-src="${src.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"]`;
      const existing = document.querySelector(selector);
      if (existing) {
        if (existing.dataset.loaded === "true") return resolve();
        existing.addEventListener("load", () => resolve(), { once: true });
        existing.addEventListener(
          "error",
          () => reject(new Error(`Failed to load ${src}`)),
          { once: true },
        );
        return;
      }
      const script = document.createElement("script");
      script.src = src;
      script.async = false;
      script.dataset.chemicalSrc = src;
      script.addEventListener(
        "load",
        () => {
          script.dataset.loaded = "true";
          resolve();
        },
        { once: true },
      );
      script.addEventListener(
        "error",
        () => reject(new Error(`Failed to load ${src}`)),
        { once: true },
      );
      document.head.appendChild(script);
    });
  }

  function startScripts() {
    if (scriptsPromise || typeof window === "undefined") return scriptsPromise;
    scriptsPromise = (async () => {
      const cfg = await loadConfig();
      await loadScript(cfg.scramjetBundlePath);
      await loadScript(cfg.scramjetControllerApiPath);
      return cfg;
    })().catch((err) => {
      scriptsPromise = null;
      throw err;
    });
    return scriptsPromise;
  }

  function startBoot() {
    if (bootPromise || typeof window === "undefined") return bootPromise;
    bootPromise = Promise.all([
      navigator.serviceWorker
        .register("/sw.js")
        .then(() => navigator.serviceWorker.ready),
      createTransport(),
    ]);
    return bootPromise;
  }

  async function initialize(cfg = {}) {
    const [
      [registration, initialTransport],
      scramjetMod,
      controllerMod,
      utilsMod,
      adblockMod,
      extensionsMod,
    ] = await Promise.all([
      startBoot(),
      import("@mercuryworkshop/scramjet"),
      import("@mercuryworkshop/scramjet-controller"),
      import("@mercuryworkshop/scramjet-utils"),
      import("./AdblockPlugin.js"),
      extensionsProp ? import("./ExtensionsPlugin.js") : Promise.resolve(null),
    ]);

    const {
      HttpCachePlugin,
      UrlWatcherPlugin,
      CatchEscapedLinksPlugin,
      EventHandlerPlugin,
      LinkHandlerPlugin,
    } = utilsMod;
    Object.assign(plugins, {
      ManagedPlugin:
        controllerMod.ManagedPlugin ??
        utilsMod.ManagedPlugin ??
        Object.getPrototypeOf(EventHandlerPlugin),
      HttpCachePlugin,
      UrlWatcherPlugin,
      CatchEscapedLinksPlugin,
      EventHandlerPlugin,
      LinkHandlerPlugin,
      AdblockPlugin: adblockMod.AdblockPlugin,
      ExtensionsPlugin: extensionsMod?.ExtensionsPlugin,
    });

    const serviceworker =
      navigator.serviceWorker.controller ?? registration.active;

    controller = new controllerMod.Controller({
      serviceworker,
      transport: initialTransport,
      config: {
        scramjetPath: cfg.scramjetPath ?? cfg.scramjetBundlePath,
        wasmPath: cfg.wasmPath,
        injectPath: cfg.injectPath,
      },
      scramjetConfig: scramjetMod.defaultConfig,
    });

    await controller.wait();
    await setupExtensions();
    ready = true;
    onready?.();
  }

  async function setupExtensions() {
    const { ExtensionsPlugin } = plugins;
    const plugin = extensionsProp?.createFramePlugin
      ? extensionsProp
      : extensionsProp
        ? new ExtensionsPlugin(extensionsProp === true ? {} : extensionsProp)
        : null;

    extensionsPlugin = plugin;
    if (!plugin) return;
    plugin.attachTabs?.(tabsAdapter);
    plugin.attachController(controller);
    try {
      await plugin.init();
    } catch (err) {
      console.error("Extension initialization error", err);
    }
  }

  export function attachTabs(adapter) {
    tabsAdapter = adapter ?? null;
    extensionsPlugin?.attachTabs?.(tabsAdapter);
    return () => {
      if (tabsAdapter === adapter) {
        tabsAdapter = null;
        extensionsPlugin?.attachTabs?.(null);
      }
    };
  }

  $effect(() => {
    if (initStarted || typeof window === "undefined") return;
    initStarted = true;
    startBoot();
    startScripts()
      .then((cfg) => initialize(cfg))
      .catch((err) => {
        initStarted = false;
        console.error("Chemical init error", err);
      });
  });

  $effect(() => {
    if (!ready || (transport === currentTransport && wisp === currentWisp)) {
      return;
    }

    const nextTransport = transport;
    const nextWisp = wisp;
    let cancelled = false;

    createTransport(nextTransport, nextWisp)
      .then((instance) => {
        if (cancelled) return;
        controller.transport = instance;
        currentTransport = nextTransport;
        currentWisp = nextWisp;
      })
      .catch((error) => {
        if (!cancelled) console.error("Transport switch error", error);
      });

    return () => {
      cancelled = true;
    };
  });

  export const defaults = {
    get plugins() {
      return defaultPlugins;
    },
    get adblock() {
      return defaultAdblock;
    },
    get extensions() {
      return extensionsPlugin;
    },
  };

  export { extensionsPlugin as extensions };

  export function createPlugin({ name, dependencies = [], install }) {
    const { ManagedPlugin } = plugins;
    if (!ManagedPlugin) throw new Error("Chemical is not ready yet");

    const plugin = new ManagedPlugin(name, dependencies);
    const baseInstall = ManagedPlugin.prototype.install;
    plugin.install = function (frame) {
      baseInstall?.call(this, frame);
      return install.call(this, frame, this);
    };
    return plugin;
  }

  const pluginApi = {
    plugins,
    createPlugin,
    get extensions() {
      return extensionsPlugin;
    },
    fetch: (...args) => fetch(...args),
    createDataURL: (...args) => createDataURL(...args),
  };

  function resolvePlugins(entries) {
    const list = Array.isArray(entries) ? entries : entries ? [entries] : [];
    const resolved = [];

    for (const entry of list) {
      if (!entry || entry.__chemicalInternalUrls) continue;

      if (typeof entry === "function") {
        if (typeof entry.prototype?.install === "function") {
          const instance = new entry();
          if (!instance.__chemicalInternalUrls) resolved.push(instance);
        } else {
          resolved.push(...resolvePlugins(entry(pluginApi)));
        }
      } else if (typeof entry === "object") {
        const isManaged =
          (plugins.ManagedPlugin && entry instanceof plugins.ManagedPlugin) ||
          typeof entry.tap === "function";
        resolved.push(
          !isManaged && typeof entry.install === "function"
            ? createPlugin(entry)
            : entry,
        );
      }
    }

    return resolved;
  }

  export function createFrame(iframe, options = {}) {
    const {
      chemicalTabId,
      extensions: frameExtensions = undefined,
      frameActions = null,
      ...frameOptions
    } = options;

    const all = [
      ...resolvePlugins(frameOptions.plugins),
      ...resolvePlugins(defaultPlugins),
    ];

    let eventHandler = null;
    const rest = [];

    for (const plugin of all) {
      const isEventHandler =
        (plugins.EventHandlerPlugin &&
          plugin instanceof plugins.EventHandlerPlugin) ||
        plugin?.name === "event-handler";

      if (isEventHandler) {
        eventHandler ??= plugin;
      } else {
        rest.push(plugin);
      }
    }

    const activeExtManager =
      frameExtensions === false
        ? null
        : frameExtensions?.createFramePlugin
          ? frameExtensions
          : extensionsPlugin;

    if (activeExtManager && activeExtManager !== extensionsPlugin) {
      activeExtManager.attachController(controller);
      void activeExtManager.init();
    }

    const extensionFrame =
      activeExtManager &&
      !rest.some((plugin) => plugin?.name === "chemical-extensions")
        ? activeExtManager.createFramePlugin(
            iframe,
            chemicalTabId ?? null,
            frameActions,
          )
        : null;

    const framePlugins = [];
    if (eventHandler) framePlugins.push(eventHandler);
    if (extensionFrame) framePlugins.push(extensionFrame.plugin);
    framePlugins.push(...rest);

    const created = controller.createFrame(iframe, {
      ...frameOptions,
      plugins: framePlugins,
    });

    if (extensionFrame) {
      const baseDestroy = created.destroy?.bind(created);
      created.destroy = () => {
        try {
          baseDestroy?.();
        } finally {
          extensionFrame.cleanup();
        }
      };
    }

    return created;
  }

  export function fetch(...args) {
    const active = controller?.transport;
    if (!active) throw new Error("Chemical is not ready yet");
    return (active.client ?? active.session).fetch(...args);
  }

  export async function createDataURL(url) {
    try {
      const response = await fetch(url);
      if (!response.ok) return undefined;
      const blob = await response.blob();
      return await new Promise((resolve) => {
        const reader = new FileReader();
        reader.onloadend = () => resolve(reader.result);
        reader.onerror = () => resolve(undefined);
        reader.readAsDataURL(blob);
      });
    } catch {
      return undefined;
    }
  }

  let mathjs = null;

  async function evaluateMath(rawQuery) {
    const query = rawQuery.toLowerCase();
    if (!isNaN(Number(query))) return null;

    const normalized = query
      .replace(/\bto\s+in\b/g, "to inch")
      .replace(/(\d\s*)in\b/g, "$1inch");

    try {
      mathjs ??= import("mathjs");
      const { evaluate } = await mathjs;
      const result = evaluate(normalized);
      const compactQuery = query.replace(/\s/g, "");

      if (typeof result === "number" && Number.isFinite(result)) {
        const text = String(parseFloat(result.toFixed(6)));
        return text === compactQuery ? null : text;
      }

      if (result && (result.isUnit || result.type === "Unit")) {
        const text = result.toString();
        const compactResult = text.replace(/\s/g, "").replace("inch", "in");
        return compactResult === compactQuery ? null : text;
      }

      return null;
    } catch {
      return null;
    }
  }

  export async function autocomplete(query) {
    const trimmed = query?.trim();
    if (!trimmed) return [];

    const internalPlugins = (
      Array.isArray(defaultPlugins) ? defaultPlugins : [defaultPlugins]
    ).filter((p) => p?.__chemicalInternalUrls);

    const internalMatches = internalPlugins.flatMap((p) => p.suggest(trimmed));
    if (
      internalMatches.length ||
      internalPlugins.some((p) => p.matches(trimmed))
    ) {
      return internalMatches;
    }

    const mathResult = await evaluateMath(trimmed);
    const mathItems = mathResult
      ? [{ type: "math", data: { equation: trimmed, result: mathResult } }]
      : [];

    try {
      const res = await fetch(
        `https://www.google.com/complete/s?q=${encodeURIComponent(trimmed)}&client=gws-wiz`,
      );
      const body = await res.text();
      const rawJson = body
        .split("window.google.ac.h(")[1]
        ?.replace(/\);?\s*$/, "");

      if (!rawJson) return mathItems;

      const parser = new DOMParser();
      const decode = (html) =>
        parser.parseFromString(html, "text/html").body.textContent ?? "";
      const fetchImage = (url) =>
        Promise.race([
          createDataURL(url),
          new Promise((resolve) => setTimeout(() => resolve(undefined), 500)),
        ]);

      const entries = JSON.parse(rawJson)[0] ?? [];
      const suggestions = await Promise.all(
        entries.map(async (item) => {
          const meta = item[3];
          if (meta?.zh) {
            const data = { title: decode(meta.zh) };
            if (meta.zi) data.description = decode(meta.zi);
            if (meta.zs) {
              const image = await fetchImage(meta.zs);
              if (image) data.image = image;
            }
            return { type: "rich", data };
          }

          const doc = parser.parseFromString(item[0], "text/html");
          const parts = Array.from(doc.body.childNodes, (node) => ({
            text: node.textContent,
            highlight: node.nodeType === 1 && node.tagName === "B",
          }));

          return {
            type: "plain",
            data: parts,
            fullURL: parts.map((p) => p.text).join(""),
          };
        }),
      );

      return [...mathItems, ...suggestions];
    } catch (error) {
      console.error("Autocomplete error", error);
      return mathItems;
    }
  }
</script>

