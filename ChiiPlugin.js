export const DEFAULT_CHOBITSU_URL = "/chobitsu/chobitsu.js";
export const DEFAULT_CHII_URL = "/chii/chii_app.html";

const codeCache = new Map();

export function getChiiFrontendUrl(chiiUrl = DEFAULT_CHII_URL) {
  if (typeof location === "undefined") return chiiUrl;
  const sep = chiiUrl.includes("?") ? "&" : "?";
  return `${chiiUrl}${sep}embedded=${encodeURIComponent(location.origin)}`;
}

async function loadChobitsuCode(chobitsuUrl = DEFAULT_CHOBITSU_URL) {
  let promise = codeCache.get(chobitsuUrl);
  if (!promise) {
    promise = globalThis
      .fetch(chobitsuUrl)
      .then(async (res) => {
        if (!res.ok) {
          throw new Error(`Failed to load chobitsu (${res.status})`);
        }
        const type = res.headers.get("content-type") || "";
        if (type.includes("text/html")) {
          throw new Error(
            `Expected JS at ${chobitsuUrl}, got HTML (is chiiPlugin() enabled in vite.config.js?)`,
          );
        }
        return res.text();
      })
      .catch((err) => {
        codeCache.delete(chobitsuUrl);
        throw err;
      });
    codeCache.set(chobitsuUrl, promise);
  }
  return promise;
}

export async function injectChobitsu(win, chobitsuUrl = DEFAULT_CHOBITSU_URL) {
  if (!win) return null;
  let doc;
  try {
    doc = win.document;
    if (!doc) return null;
  } catch {
    return null;
  }

  if (win.chobitsu) return win.chobitsu;

  const code = await loadChobitsuCode(chobitsuUrl);
  if (win.chobitsu) return win.chobitsu;

  const wrapped = `(function(){var define,module,exports;\n${code}\n})();`;

  const mountTarget = () => doc.head ?? doc.documentElement;
  if (!mountTarget()) {
    await new Promise((resolve) => {
      doc.addEventListener("DOMContentLoaded", resolve, { once: true });
    });
  }

  const target = mountTarget();
  if (target) {
    const script = doc.createElement("script");
    script.textContent = wrapped;
    target.appendChild(script);
    script.remove();
  }

  if (!win.chobitsu && typeof win.eval === "function") {
    win.eval(wrapped);
  }

  return win.chobitsu ?? null;
}

export function createChiiBridge({
  targetIframe,
  devtoolsIframe,
  chobitsuUrl = DEFAULT_CHOBITSU_URL,
}) {
  let disposed = false;
  let chobitsu = null;
  let attaching = false;
  const pending = [];

  const targetOrigin = typeof location !== "undefined" ? location.origin : "*";

  function flushPending() {
    if (!chobitsu || disposed) return;
    while (pending.length) {
      const msg = pending.shift();
      try {
        chobitsu.sendRawMessage(msg);
      } catch {}
    }
  }

  async function attach() {
    if (disposed || attaching) return;
    const win = targetIframe?.contentWindow;
    if (!win) return;

    attaching = true;
    try {
      const instance = await injectChobitsu(win, chobitsuUrl);
      if (disposed || !instance || targetIframe?.contentWindow !== win) return;
      chobitsu = instance;
      chobitsu.setOnMessage((message) => {
        if (disposed) return;
        try {
          devtoolsIframe?.contentWindow?.postMessage(message, targetOrigin);
        } catch {}
      });
      flushPending();
    } catch (err) {
      console.error("[chemical] Chii attach failed", err);
    } finally {
      attaching = false;
    }
  }

  function onMessage(e) {
    if (disposed || e.source !== devtoolsIframe?.contentWindow) return;
    if (typeof e.data !== "string") return;

    if (chobitsu) {
      try {
        chobitsu.sendRawMessage(e.data);
      } catch {}
    } else {
      pending.push(e.data);
      void attach();
    }
  }

  function onTargetLoad() {
    chobitsu = null;
    void attach();
  }

  window.addEventListener("message", onMessage);
  targetIframe?.addEventListener("load", onTargetLoad);
  void attach();

  return {
    attach,
    destroy() {
      if (disposed) return;
      disposed = true;
      pending.length = 0;
      window.removeEventListener("message", onMessage);
      targetIframe?.removeEventListener("load", onTargetLoad);
      try {
        chobitsu?.setOnMessage?.(() => {});
      } catch {}
      chobitsu = null;
    },
  };
}

export class ChiiPlugin {
  name = "chemical-chii";

  constructor(options = {}) {
    this.chobitsuUrl = options.chobitsuUrl ?? DEFAULT_CHOBITSU_URL;
    this.isEnabled = options.isEnabled ?? (() => false);
    this.onDocumentReady = options.onDocumentReady ?? null;
  }

  install(frame, plugin) {
    plugin.tap(frame.hooks.init.post, (context) => {
      if (!context?.isTopLevel || !this.isEnabled()) return;
      const win = context.window;
      if (!win) return;
      void injectChobitsu(win, this.chobitsuUrl)
        .then(() => {
          this.onDocumentReady?.(win);
        })
        .catch(() => {});
    });
  }
}

export default ChiiPlugin;
