const SKIP_TAGS = new Set(["SCRIPT", "STYLE", "NOSCRIPT", "TEXTAREA", "INPUT"]);
const PATCH_ATTRS = ["aria-label", "title"];

function isWebStoreUrl(rawUrl) {
  if (!rawUrl) return false;
  try {
    const { hostname, pathname } = new URL(String(rawUrl));
    return (
      hostname === "chromewebstore.google.com" ||
      (hostname === "chrome.google.com" && pathname.startsWith("/webstore"))
    );
  } catch {
    return false;
  }
}

function buildWebStorePlugin(options = {}) {
  const {
    addText = "Install Extension",
    removeText = "Remove Extension",
    addedText = "has been installed",
    removedText = "has been removed",
    replacements = null,
  } = options;

  const rules = replacements ?? [
    [/\bhas\s+been\s+added\s+to\s+Chrome\b/gi, addedText],
    [/\bhas\s+been\s+removed\s+from\s+Chrome\b/gi, removedText],
    [/\bAdd\s+to\s+Chrome\b/gi, addText],
    [/\bRemove\s+from\s+Chrome\b/gi, removeText],
    [/\bAdded\s+to\s+Chrome\b/gi, "Installed"],
    [/\bRemoved\s+from\s+Chrome\b/gi, "Removed"],
  ];

  const rewrite = (text) => {
    if (!text) return text;
    let out = text;
    for (const [pattern, replacement] of rules) {
      out = out.replace(pattern, replacement);
    }
    return out;
  };

  const patchTextNode = (node) => {
    const parent = node.parentElement;
    if (parent && SKIP_TAGS.has(parent.tagName)) return;
    const prev = node.nodeValue;
    if (!prev) return;
    const next = rewrite(prev);
    if (next !== prev) node.nodeValue = next;
  };

  const patchElementAttrs = (el) => {
    if (!el || el.nodeType !== 1 || SKIP_TAGS.has(el.tagName)) return;
    for (const attr of PATCH_ATTRS) {
      const prev = el.getAttribute(attr);
      if (!prev) continue;
      const next = rewrite(prev);
      if (next !== prev) el.setAttribute(attr, next);
    }
  };

  const patchSubtree = (doc, root) => {
    if (!root) return;
    if (root.nodeType === 3) {
      patchTextNode(root);
      return;
    }
    if (root.nodeType !== 1 && root.nodeType !== 9) return;
    if (root.nodeType === 1) {
      if (SKIP_TAGS.has(root.tagName)) return;
      patchElementAttrs(root);
    }

    const walker = doc.createTreeWalker(root, 5);
    let node;
    while ((node = walker.nextNode())) {
      if (node.nodeType === 3) patchTextNode(node);
      else if (node.nodeType === 1) patchElementAttrs(node);
    }
  };

  return {
    name: "chemical-webstore",
    install(frame, plugin) {
      let cleanupTop = null;

      plugin.tap(frame.hooks.init.post, (context) => {
        if (!context?.isTopLevel) return;

        cleanupTop?.();
        cleanupTop = null;

        const win = context.window;
        const url = String(context?.client?.url ?? "");
        if (!win || !isWebStoreUrl(url)) return;

        const doc = win.document;
        if (!doc) return;

        let observer = null;
        let disposed = false;

        const startObserver = () => {
          if (disposed || observer || !doc.documentElement) return;
          patchSubtree(doc, doc.documentElement);
          observer = new MutationObserver((mutations) => {
            for (const m of mutations) {
              if (m.type === "characterData") {
                patchTextNode(m.target);
              } else if (m.type === "attributes") {
                patchElementAttrs(m.target);
              } else {
                for (const node of m.addedNodes) {
                  patchSubtree(doc, node);
                }
              }
            }
          });
          observer.observe(doc.documentElement, {
            childList: true,
            subtree: true,
            characterData: true,
            attributes: true,
            attributeFilter: PATCH_ATTRS,
          });
        };

        const onReady = () => {
          startObserver();
          if (doc.documentElement) patchSubtree(doc, doc.documentElement);
        };

        if (doc.readyState !== "loading") {
          startObserver();
        } else {
          doc.addEventListener("DOMContentLoaded", onReady, { once: true });
        }
        win.addEventListener("load", onReady, { once: true });

        const cleanup = () => {
          if (disposed) return;
          disposed = true;
          observer?.disconnect();
          observer = null;
          doc.removeEventListener("DOMContentLoaded", onReady);
          win.removeEventListener("load", onReady);
          win.removeEventListener("pagehide", cleanup);
        };

        win.addEventListener("pagehide", cleanup, { once: true });
        cleanupTop = cleanup;
      });
    },
  };
}

export function WebStorePlugin(options = {}) {
  if (options && typeof options.createPlugin === "function") {
    return buildWebStorePlugin({});
  }
  return () => buildWebStorePlugin(options);
}

export default WebStorePlugin;
