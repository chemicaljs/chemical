export const DEFAULT_CHOBITSU_URL = "/chobitsu/chobitsu.js";
export const DEFAULT_CHII_URL = "/chii/chii_app.html";

const codeCache = new Map();

// Scramjet clients of the top-level documents in frames with a ChiiPlugin,
// keyed by window, so devtools can relax the page's emulated CSP.
const frameClients = new WeakMap();

/**
 * Scramjet enforces the page's Content-Security-Policy itself, so on sites
 * without 'unsafe-eval' (GitHub, Hacker News, Google...) every console
 * expression fails with an EvalError. Real DevTools ignore the page's CSP
 * for console evaluation; this drops the header-delivered policy for the
 * document devtools is attached to so the console works there too.
 */
export function allowDevtoolsEval(win) {
  const client = win && frameClients.get(win);
  if (!client?.initHeaders) return;
  try {
    client.initHeaders.delete("content-security-policy");
    client.box?.cspStates?.delete(client);
  } catch {}
}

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

  allowDevtoolsEval(win);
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

function findInShadow(root, selector) {
  if (!root) return null;
  const direct = root.querySelector?.(selector);
  if (direct) return direct;
  const nodes = root.querySelectorAll?.("*") ?? [];
  for (const el of nodes) {
    if (el.shadowRoot) {
      const hit = findInShadow(el.shadowRoot, selector);
      if (hit) return hit;
    }
  }
  return null;
}

function mountCloseButton(devtoolsIframe, onClose) {
  if (!devtoolsIframe || typeof onClose !== "function") return () => {};

  let stopped = false;
  let timer = null;
  let injectedBtn = null;

  const tryMount = () => {
    if (stopped) return true;
    let doc;
    try {
      doc = devtoolsIframe.contentDocument;
    } catch {
      return true;
    }
    if (!doc?.body) return false;

    const dotsBtn = findInShadow(
      doc.body,
      'button[aria-label*="Customize and control"]',
    );
    if (!dotsBtn?.parentNode) return false;

    const existing = dotsBtn.parentNode.querySelector("[data-chemical-close]");
    if (existing) {
      injectedBtn = existing;
      return true;
    }

    const btn = doc.createElement("button");
    btn.type = "button";
    btn.className = "toolbar-button toolbar-item";
    btn.setAttribute("aria-label", "Close");
    btn.title = "Close";
    btn.dataset.chemicalClose = "";
    btn.style.color =
      "var(--icon-default, var(--sys-color-on-surface-subtle, var(--color-text-secondary, currentColor)))";

    const svgNS = "http://www.w3.org/2000/svg";
    const svg = doc.createElementNS(svgNS, "svg");
    svg.setAttribute("viewBox", "0 0 20 20");
    svg.setAttribute("width", "20");
    svg.setAttribute("height", "20");
    svg.style.cssText = "display:block;fill:currentColor;pointer-events:none;";

    const path = doc.createElementNS(svgNS, "path");
    path.setAttribute(
      "d",
      "M6.06 15 5 13.94 8.94 10 5 6.06 6.06 5 10 8.94 13.94 5 15 6.06 11.06 10 15 13.94 13.94 15 10 11.06 6.06 15Z",
    );
    svg.appendChild(path);
    btn.appendChild(svg);

    btn.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      onClose();
    });

    dotsBtn.insertAdjacentElement("afterend", btn);
    injectedBtn = btn;
    return true;
  };

  const poll = () => {
    clearInterval(timer);
    let attempts = 0;
    if (tryMount()) return;
    timer = setInterval(() => {
      attempts++;
      if (tryMount() || attempts >= 60) {
        clearInterval(timer);
        timer = null;
      }
    }, 100);
  };

  devtoolsIframe.addEventListener("load", poll);
  poll();

  return () => {
    stopped = true;
    clearInterval(timer);
    devtoolsIframe.removeEventListener("load", poll);
    injectedBtn?.remove();
    injectedBtn = null;
  };
}

export function createChiiBridge({
  targetIframe,
  devtoolsIframe,
  chobitsuUrl = DEFAULT_CHOBITSU_URL,
  onClose = null,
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

  const unmountClose = mountCloseButton(devtoolsIframe, onClose);

  window.addEventListener("message", onMessage);
  targetIframe?.addEventListener("load", onTargetLoad);
  void attach();

  return {
    attach,
    destroy() {
      if (disposed) return;
      disposed = true;
      pending.length = 0;
      unmountClose();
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
    const chobitsuUrl = options.chobitsuUrl ?? DEFAULT_CHOBITSU_URL;
    const isEnabled = options.isEnabled ?? (() => false);
    const onDocumentReady = options.onDocumentReady ?? null;

    this.chobitsuUrl = chobitsuUrl;
    this.isEnabled = isEnabled;
    this.onDocumentReady = onDocumentReady;

    this.install = (frame, plugin) => {
      plugin.tap(frame.hooks.init.post, (context) => {
        if (!context?.isTopLevel) return;
        const win = context.window;
        if (!win) return;
        if (context.client) frameClients.set(win, context.client);
        if (!isEnabled()) return;
        void injectChobitsu(win, chobitsuUrl)
          .then(() => {
            onDocumentReady?.(win);
          })
          .catch(() => {});
      });
    };
  }
}

export default ChiiPlugin;
