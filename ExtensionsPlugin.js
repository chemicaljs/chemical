import {
  ExtensionsEngine,
  EXTENSIONS_PLUGIN_NAME,
} from "./extensions/index.ts";

export {
  ExtensionsEngine,
  ExtensionsFramePlugin,
  EXTENSIONS_PLUGIN_NAME,
  matchPattern,
  urlMatchesPatterns,
  findMatchingCommand,
  triggerCommand,
  shortcutMatches,
  extensionOrigin,
  extensionUrl,
  parseExtensionUrl,
  displayExtensionUrl,
  normalizeExtensionUrl,
  BLOCKED_HEADER,
  isChromeWebStore,
  chromeUserAgent,
} from "./extensions/index.ts";

function titleOf(element) {
  try {
    return element?.contentDocument?.title ?? "";
  } catch {
    return "";
  }
}

/**
 * Chemical's browser-extension manager. This is the engine itself: the tab
 * registry, host bindings and action-popup UI live on the same object as the
 * `chrome.*` API emulation, so there is no adapter layer to keep in sync.
 */
export class ExtensionsPlugin extends ExtensionsEngine {
  name = EXTENSIONS_PLUGIN_NAME;

  constructor(options = {}) {
    const {
      host = {},
      controller = null,
      // callbacks for hosts that want extensions to drive their tab UI
      onNavigate = null, // (tabId, url) => void
      onCreateTab = null, // (url, { active, openerTabId }) => number | null
      onCloseTab = null, // (tabId) => void
      onReloadTab = null, // (tabId) => void
      onActivateTab = null, // (tabId) => void
      popupRoot = null, // element popup overlays mount into (defaults to document.body)
      ...engineOptions
    } = options;

    let self;
    super({
      ...engineOptions,
      controller,
      host: {
        getTabId: (win) => self.tabIdForWindow(win),
        getTab: (id) => self.tabInfo(id),
        getAllTabs: () => self.allTabs(),
        getActiveTabId: () => self.activeTabId,
        getTabWindow: (id) => self.tabWindow(id),
        navigateTab: (id, url) => self.navigateTab(id, url),
        createTab: (url, opts) => self.createTab(url, opts),
        closeTab: (id) => self.closeTab(id),
        reloadTab: (id) => self.reloadTab(id),
        activateTab: (id) => self.activateTab(id),
        goBack: (id) => self.goBack(id),
        goForward: (id) => self.goForward(id),
        // extension action popups ("the popup thingy")
        openPopup: (extId, tabId) => {
          void self.openPopup(extId, tabId ?? null);
          return true;
        },
        closePopup: (extId) => self.closePopup(extId),
        ...host,
      },
    });
    self = this;

    this.controller = controller;
    this.userHost = host;
    this.onNavigate = onNavigate;
    this.onCreateTab = onCreateTab;
    this.onCloseTab = onCloseTab;
    this.onReloadTab = onReloadTab;
    this.onActivateTab = onActivateTab;

    /** @type {Map<number, {id:number, element:HTMLIFrameElement, kind:string, url:string, title:string, active:boolean, windowId:number, pinned?:boolean, chemicalTabId?:string|null}>} */
    this.tabs = new Map();
    this.nextTabId = 1;
    /** @type {WeakMap<HTMLIFrameElement, number>} */
    this.tabForElement = new WeakMap();
    this.activeTabId = null;
    /** chemical tab id (string) -> extension tab id (number) */
    this.chemicalTabIds = new Map();
    this.tabsAdapter = null;

    /** @type {Map<string, HTMLElement>} extId -> popup overlay element */
    this.popups = new Map();
    /** element to append popup overlays to (defaults to document.body) */
    this.popupRoot = popupRoot;
  }

  // ---- engine defaults that know about Chemical's active tab ----------------

  attachController(controller) {
    super.attachController(controller);
    return this;
  }

  getPopupPage(extId, tabId = this.activeTabId) {
    return this.getExtensionPopupPage(extId, tabId ?? null);
  }

  clickAction(extId, tabId = this.activeTabId) {
    return super.clickAction(extId, tabId ?? null);
  }

  async mountPopup(frame, extId, tabId = this.activeTabId) {
    await this.init();
    return super.mountExtensionPopup(frame, extId, tabId ?? null);
  }

  async installExtension(buffer, filename = "extension.crx") {
    await this.init();
    return super.installExtension(buffer, filename);
  }

  async uninstallExtension(extId) {
    await this.init();
    return super.uninstallExtension(extId);
  }

  async setExtensionEnabled(extId, enabled) {
    await this.init();
    return super.setExtensionEnabled(extId, enabled);
  }

  async reloadExtension(extId) {
    await this.init();
    return super.reloadExtension(extId);
  }

  // ---- extension action popups ---------------------------------------------

  /**
   * Open an extension's action popup. By default renders a Chrome-style bubble
   * anchored under the toolbar button (or top-right if there is no anchor).
   * Pass `{ mount }` to control where it goes (an iframe element, or a callback
   * receiving the iframe to mount it yourself).
   * Returns false if the extension has no popup.
   */
  async openPopup(extId, tabId = this.activeTabId, options = {}) {
    await this.init();
    const tid = tabId ?? null;
    const page = this.getExtensionPopupPage(extId, tid);
    if (!page) return false;

    // caller-provided target?
    if (typeof options.mount === "function") {
      const iframe = document.createElement("iframe");
      iframe.style.cssText = "width:100%;height:100%;border:0;display:block;";
      const ok = await this.mountExtensionPopup(iframe, extId, tid);
      if (!ok) return false;
      const cleanup = options.mount(iframe, extId) ?? null;
      this.popups.set(extId, { element: iframe, cleanup });
      return true;
    }

    await this.waitForController();
    // Chrome only shows one extension popup at a time
    for (const id of [...this.popups.keys()]) if (id !== extId) this.closePopup(id);
    this.closePopup(extId);

    const width = Number.parseInt(String(options.width ?? "400"), 10) || 400;
    const height = Number.parseInt(String(options.height ?? "520"), 10) || 520;
    const anchor = options.anchor?.getBoundingClientRect ? options.anchor : null;
    const rect = anchor?.getBoundingClientRect?.();
    const gap = 6;
    const maxHeight = rect
      ? Math.max(180, window.innerHeight - rect.bottom - 16)
      : Math.min(height, window.innerHeight - 24);
    const left = rect
      ? Math.round(
          Math.max(8, Math.min(rect.right - width, window.innerWidth - width - 8)),
        )
      : null;
    const top = rect
      ? Math.round(
          Math.min(rect.bottom + gap, window.innerHeight - Math.min(height, maxHeight) - 8),
        )
      : null;

    const root = document.createElement("div");
    root.className = "chemical-extension-popup";
    root.dataset.extId = extId;
    root.setAttribute("role", "dialog");
    root.setAttribute("aria-label", `${extId} popup`);
    Object.assign(root.style, {
      position: "fixed",
      zIndex: "2147483647",
      top: rect ? `${top}px` : "12px",
      left: rect ? `${left}px` : "auto",
      right: rect ? "auto" : "12px",
      width: `${width}px`,
      height: `min(${height}px, ${maxHeight}px)`,
      maxWidth: "calc(100vw - 16px)",
      maxHeight: "calc(100vh - 16px)",
      background: "#fff",
      border: "1px solid #dadce0",
      borderRadius: "10px",
      boxShadow: "0 4px 16px rgba(0,0,0,.2), 0 1px 2px rgba(0,0,0,.1)",
      overflow: "visible",
      display: "flex",
      flexDirection: "column",
      fontFamily: "Arial, system-ui, sans-serif",
    });

    // little pointer aimed at the toolbar icon, like Chrome's bubble
    if (rect) {
      const arrow = document.createElement("div");
      const center = rect.left + rect.width / 2 - left;
      const arrowX = Math.max(12, Math.min(width - 12, center));
      Object.assign(arrow.style, {
        position: "absolute",
        top: "-7px",
        right: `${Math.max(4, Math.min(width - 16, width - arrowX - 6))}px`,
        width: "12px",
        height: "12px",
        background: "#fff",
        borderLeft: "1px solid #dadce0",
        borderTop: "1px solid #dadce0",
        transform: "rotate(45deg)",
        pointerEvents: "none",
      });
      root.appendChild(arrow);
    }

    const body = document.createElement("div");
    Object.assign(body.style, {
      flex: "1",
      minHeight: "0",
      borderRadius: "9px",
      overflow: "hidden",
      background: "#fff",
    });
    const iframe = document.createElement("iframe");
    iframe.style.cssText = "width:100%;height:100%;border:0;display:block;background:#fff";
    body.appendChild(iframe);
    root.appendChild(body);
    (this.popupRoot ?? document.body).appendChild(root);

    // Chrome closes popups on outside click / Escape (even when focus is elsewhere)
    const onPointerDown = (e) => {
      if (root.contains(e.target) || anchor?.contains?.(e.target)) return;
      this.closePopup(extId);
    };
    const onKey = (e) => {
      if (e.key === "Escape") this.closePopup(extId);
    };
    document.addEventListener("pointerdown", onPointerDown, true);
    document.addEventListener("keydown", onKey, true);
    const cleanup = () => {
      document.removeEventListener("pointerdown", onPointerDown, true);
      document.removeEventListener("keydown", onKey, true);
    };

    const ok = await this.mountExtensionPopup(iframe, extId, tid);
    if (!ok) {
      cleanup();
      root.remove();
      return false;
    }

    this.popups.set(extId, { element: root, cleanup });
    return true;
  }

  /** Close an open extension popup. */
  closePopup(extId) {
    const entry = this.popups.get(extId);
    this.popups.delete(extId);
    // unmount the scramjet frame first (without re-triggering host.closePopup)
    const iframe = entry?.element?.querySelector?.("iframe") ?? null;
    try {
      this.unmountExtensionPopup(iframe ?? entry?.element);
    } catch {}
    try {
      entry?.cleanup?.();
    } catch {}
    try {
      entry?.element?.remove?.();
    } catch {}
  }

  attachTabs(adapter) {
    this.tabsAdapter = adapter ?? null;
    if (this.tabsAdapter?.activeId) this.setActiveTab(this.tabsAdapter.activeId);
    return this;
  }

  // ---- Chemical tab tracking ------------------------------------------------

  /**
   * Register a proxied iframe and return the per-frame plugin plus its cleanup.
   * `Chemical.createFrame` is the only caller; everything else on this object
   * uses the same registry.
   */
  createFramePlugin(element, chemicalTabId = null) {
    const tabId = this.registerFrame(element, { chemicalTabId });
    if (tabId === null) return null;
    return {
      plugin: this.createPlugin(tabId, { kind: "tab" }),
      cleanup: () => this.unregisterFrame(element),
    };
  }

  /** Register a proxied iframe as an extension-visible tab. Returns its numeric tab id. */
  registerFrame(element, info = {}) {
    if (!element) return null;

    const chemicalTabId =
      info.chemicalTabId !== undefined ? info.chemicalTabId : info.tabId ?? null;

    // reuse an id across re-registrations of the same element / chemical tab
    let id = this.tabForElement.get(element);
    if (id === undefined && typeof chemicalTabId === "string" && chemicalTabId) {
      id = this.chemicalTabIds.get(chemicalTabId);
    }
    if (id === undefined) id = this.nextTabId++;

    const previous = this.tabs.get(id) ?? {};
    const tab = {
      windowId: 1,
      kind: "tab",
      url: "",
      title: "",
      active: false,
      ...previous,
      ...info,
      id,
      element,
      kind: info.kind ?? previous.kind ?? "tab",
      chemicalTabId:
        typeof chemicalTabId === "string" ? chemicalTabId : previous.chemicalTabId ?? null,
    };
    delete tab.tabId;

    this.tabs.set(id, tab);
    this.tabForElement.set(element, id);
    if (typeof tab.chemicalTabId === "string" && tab.chemicalTabId) {
      this.chemicalTabIds.set(tab.chemicalTabId, id);
    }

    this.notifyTabCreated(id);
    if (this.activeTabId === null) this.setActiveTab(id);
    return id;
  }

  /** Mark a registered tab active. Accepts the numeric id or Chemical's string tab id. */
  setActiveTab(tabId) {
    const id = this.resolveTabId(tabId);
    if (id === null) return;
    if (this.activeTabId === id) return;
    if (this.activeTabId !== null) {
      const prev = this.tabs.get(this.activeTabId);
      if (prev) prev.active = false;
    }
    this.activeTabId = id;
    const tab = this.tabs.get(id);
    if (tab) tab.active = true;
    this.notifyTabActivated(id, tab?.windowId ?? 1);
  }

  unregisterFrame(elementOrTabId) {
    let id = null;
    if (typeof elementOrTabId === "number") id = elementOrTabId;
    else if (elementOrTabId && typeof elementOrTabId === "object") {
      id = this.tabForElement.get(elementOrTabId) ?? null;
    } else id = this.resolveTabId(elementOrTabId);

    if (id === null) return;
    const tab = this.tabs.get(id);
    if (tab?.chemicalTabId) this.chemicalTabIds.delete(tab.chemicalTabId);
    this.tabs.delete(id);
    if (this.activeTabId === id) this.activeTabId = null;
    this.notifyTabRemoved(id, tab?.windowId ?? 1);
    if (this.activeTabId === null && this.tabsAdapter?.activeId) {
      this.setActiveTab(this.tabsAdapter.activeId);
    }
  }

  updateFrame(element, changes = {}) {
    const id = this.tabForElement.get(element);
    if (id === undefined) return;
    const tab = this.tabs.get(id);
    if (!tab) return;
    Object.assign(tab, changes);
    this.notifyTabUpdated(id, changes);
  }

  resolveTabId(tabId) {
    if (typeof tabId === "number") return this.tabs.has(tabId) ? tabId : null;
    if (typeof tabId === "string") {
      const numeric = Number(tabId);
      if (Number.isInteger(numeric) && this.tabs.has(numeric)) return numeric;
      return this.chemicalTabIds.get(tabId) ?? null;
    }
    return null;
  }

  chemicalIdFor(tabId) {
    const id = this.resolveTabId(tabId);
    if (id === null) return tabId;
    return this.tabs.get(id)?.chemicalTabId ?? tabId;
  }

  // ---- host bindings used by the chrome.* API emulation ---------------------

  tabIdForWindow(win) {
    if (!win) return null;
    for (const tab of this.tabs.values()) {
      try {
        if (tab.element?.contentWindow === win) {
          return tab.kind === "tab" ? tab.id : null;
        }
      } catch {}
    }
    // engine-created frames (background / popup / offscreen) are not Chemical tabs
    return null;
  }

  tabInfo(tabId) {
    const tab = this.tabs.get(tabId);
    if (!tab) return null;
    let url = tab.url || "";
    if (!url) {
      try {
        url = tab.element?.contentWindow?.location?.href ?? "";
      } catch {}
    }
    return {
      id: tab.id,
      windowId: tab.windowId ?? 1,
      url,
      title: tab.title || titleOf(tab.element) || url,
      active: tab.active ?? this.activeTabId === tab.id,
      pinned: tab.pinned ?? false,
      status: tab.status ?? "complete",
    };
  }

  allTabs() {
    const out = [];
    for (const id of this.tabs.keys()) {
      // only extension-visible tabs; engine background frames aren't registered here
      const info = this.tabInfo(id);
      if (info) out.push(info);
    }
    return out;
  }

  tabWindow(tabId) {
    try {
      return this.tabs.get(tabId)?.element?.contentWindow ?? null;
    } catch {
      return null;
    }
  }

  navigateTab(tabId, url) {
    if (this.tabsAdapter?.navigateTab) {
      this.tabsAdapter.navigateTab(this.chemicalIdFor(tabId), url);
      return;
    }
    if (this.onNavigate) return this.onNavigate(tabId, url);
    if (tabId === null) return this.createTab(url, { active: true });
    const tab = this.tabs.get(tabId);
    // scramjet stores its Frame handle on the element under Symbol.for("controller frame handle")
    const frame = tab?.element?.[Symbol.for("controller frame handle")];
    try {
      const frames = this.controller?.frames ?? [];
      const match = frames.find((f) => f.element === tab?.element) ?? frame;
      if (match?.go) return match.go(url);
    } catch {}
    try {
      if (tab?.element?.contentWindow) tab.element.contentWindow.location.href = url;
    } catch {}
  }

  async createTab(url, options = {}) {
    if (this.tabsAdapter?.createTab) {
      const id = await this.tabsAdapter.createTab(url, options);
      return typeof id === "number" ? id : null;
    }
    if (this.onCreateTab) {
      const id = await this.onCreateTab(url, options);
      if (id !== null && id !== undefined) return id;
    }
    return null;
  }

  closeTab(tabId) {
    if (this.tabsAdapter?.closeTab) return this.tabsAdapter.closeTab(this.chemicalIdFor(tabId));
    if (this.onCloseTab) return this.onCloseTab(tabId);
  }

  reloadTab(tabId) {
    if (this.tabsAdapter?.reloadTab) return this.tabsAdapter.reloadTab(this.chemicalIdFor(tabId));
    if (this.onReloadTab) return this.onReloadTab(tabId);
    try {
      this.tabWindow(tabId)?.location?.reload?.();
    } catch {}
  }

  activateTab(tabId) {
    if (this.tabsAdapter?.activateTab) return this.tabsAdapter.activateTab(this.chemicalIdFor(tabId));
    if (this.onActivateTab) return this.onActivateTab(tabId);
    this.setActiveTab(tabId);
  }

  goBack(tabId) {
    if (this.tabsAdapter?.goBack) return this.tabsAdapter.goBack(this.chemicalIdFor(tabId));
    try {
      this.tabWindow(tabId)?.history?.back?.();
    } catch {}
  }

  goForward(tabId) {
    if (this.tabsAdapter?.goForward) return this.tabsAdapter.goForward(this.chemicalIdFor(tabId));
    try {
      this.tabWindow(tabId)?.history?.forward?.();
    } catch {}
  }
}

export default ExtensionsPlugin;
