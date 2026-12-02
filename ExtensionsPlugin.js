import {
  EXTENSIONS_PLUGIN_NAME,
  ExtensionsEngine,
} from "./extensions/index.ts";

export {
  BLOCKED_HEADER,
  chromeUserAgent,
  displayExtensionUrl,
  extensionOrigin,
  EXTENSIONS_PLUGIN_NAME,
  ExtensionsEngine,
  ExtensionsFramePlugin,
  extensionUrl,
  findMatchingCommand,
  isChromeWebStore,
  matchPattern,
  normalizeExtensionUrl,
  parseExtensionUrl,
  shortcutMatches,
  triggerCommand,
  urlMatchesPatterns,
} from "./extensions/index.ts";

function titleOf(element) {
  try {
    return element?.contentDocument?.title ?? "";
  } catch {
    return "";
  }
}

export class ExtensionsPlugin extends ExtensionsEngine {
  name = EXTENSIONS_PLUGIN_NAME;

  constructor(options = {}) {
    const {
      host = {},
      controller = null,
      onNavigate = null,
      onCreateTab = null,
      onCloseTab = null,
      onReloadTab = null,
      onActivateTab = null,
      popupRoot = null,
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

    this.tabs = new Map();
    this.nextTabId = 1;
    this.tabForElement = new WeakMap();
    this.activeTabId = null;
    this.chemicalTabIds = new Map();
    this.tabsAdapter = null;

    this.popups = new Map();
    this.popupListeners = new Set();
    this.popupRoot = popupRoot;
    this.popupMount = null;
  }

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
    this.closePopup(extId);
    return super.uninstallExtension(extId);
  }

  async setExtensionEnabled(extId, enabled) {
    await this.init();
    if (!enabled) this.closePopup(extId);
    return super.setExtensionEnabled(extId, enabled);
  }

  async reloadExtension(extId) {
    await this.init();
    return super.reloadExtension(extId);
  }

  setPopupMount(mountFn) {
    this.popupMount = typeof mountFn === "function" ? mountFn : null;
    return () => {
      if (this.popupMount === mountFn) this.popupMount = null;
    };
  }

  getOpenPopupId() {
    return this.popups.keys().next().value ?? null;
  }

  isPopupOpen(extId) {
    return this.popups.has(extId);
  }

  onPopupChange(listener) {
    this.popupListeners.add(listener);
    return () => this.popupListeners.delete(listener);
  }

  notifyPopupChange() {
    const openId = this.getOpenPopupId();
    for (const listener of this.popupListeners) {
      try {
        listener(openId);
      } catch {}
    }
  }

  async openPopup(extId, tabId = this.activeTabId, options = {}) {
    if (typeof document === "undefined") return false;
    await this.init();
    const tid = tabId ?? null;
    const page = this.getExtensionPopupPage(extId, tid);
    if (!page) return false;

    await this.waitForController();
    for (const id of [...this.popups.keys()]) {
      if (id !== extId) this.closePopup(id);
    }
    this.closePopup(extId);

    const customMount =
      typeof options.mount === "function" ? options.mount : this.popupMount;

    if (customMount) {
      const iframe = document.createElement("iframe");
      iframe.style.cssText = "width:100%;height:100%;border:0;display:block;";
      const cleanup = customMount(iframe, extId, options) ?? null;
      const ok = await this.mountExtensionPopup(iframe, extId, tid);
      if (!ok) {
        try {
          cleanup?.();
        } catch {}
        iframe.remove();
        return false;
      }
      this.popups.set(extId, { element: iframe, cleanup });
      this.notifyPopupChange();
      return true;
    }

    const width = Number.parseInt(String(options.width ?? "400"), 10) || 400;
    const height = Number.parseInt(String(options.height ?? "520"), 10) || 520;
    const anchor = options.anchor?.getBoundingClientRect
      ? options.anchor
      : null;
    const rect = anchor?.getBoundingClientRect?.();
    const gap = 8;
    const maxHeight = rect
      ? Math.max(180, window.innerHeight - rect.bottom - 16)
      : Math.min(height, window.innerHeight - 24);
    const left = rect
      ? Math.round(
          Math.max(
            8,
            Math.min(rect.right - width, window.innerWidth - width - 8),
          ),
        )
      : null;
    const top = rect
      ? Math.round(
          Math.min(
            rect.bottom + gap,
            window.innerHeight - Math.min(height, maxHeight) - 8,
          ),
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
      fontFamily: "system-ui, -apple-system, sans-serif",
    });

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
    iframe.style.cssText =
      "width:100%;height:100%;border:0;display:block;background:#fff";
    body.appendChild(iframe);
    root.appendChild(body);
    (this.popupRoot ?? document.body).appendChild(root);

    const onPointerDown = (e) => {
      if (root.contains(e.target) || anchor?.contains?.(e.target)) return;
      this.closePopup(extId);
    };
    const onKey = (e) => {
      if (e.key === "Escape") this.closePopup(extId);
    };
    const onBlur = () => {
      setTimeout(() => {
        if (!this.popups.has(extId)) return;
        const active = document.activeElement;
        if (active && root.contains(active)) return;
        if (active?.tagName === "IFRAME") this.closePopup(extId);
      }, 0);
    };
    document.addEventListener("pointerdown", onPointerDown, true);
    document.addEventListener("keydown", onKey, true);
    window.addEventListener("blur", onBlur);

    const cleanup = () => {
      document.removeEventListener("pointerdown", onPointerDown, true);
      document.removeEventListener("keydown", onKey, true);
      window.removeEventListener("blur", onBlur);
    };

    const ok = await this.mountExtensionPopup(iframe, extId, tid);
    if (!ok) {
      cleanup();
      root.remove();
      return false;
    }

    this.popups.set(extId, { element: root, cleanup });
    this.notifyPopupChange();
    return true;
  }

  closePopup(extId) {
    const entry = this.popups.get(extId);
    if (!entry) return;
    this.popups.delete(extId);
    const iframe =
      entry.element?.tagName === "IFRAME"
        ? entry.element
        : (entry.element?.querySelector?.("iframe") ?? null);
    try {
      this.unmountExtensionPopup(iframe ?? entry.element);
    } catch {}
    try {
      entry.cleanup?.();
    } catch {}
    try {
      entry.element?.remove?.();
    } catch {}
    this.notifyPopupChange();
  }

  closeAllPopups() {
    for (const id of [...this.popups.keys()]) {
      this.closePopup(id);
    }
  }

  attachTabs(adapter) {
    this.tabsAdapter = adapter ?? null;
    if (this.tabsAdapter?.activeId)
      this.setActiveTab(this.tabsAdapter.activeId);
    return this;
  }

  createFramePlugin(element, chemicalTabId = null, actions = null) {
    const tabId = this.registerFrame(element, { chemicalTabId, actions });
    if (tabId === null) return null;
    return {
      plugin: this.createPlugin(tabId, { kind: "tab" }),
      cleanup: () => this.unregisterFrame(element),
    };
  }

  registerFrame(element, info = {}) {
    if (!element) return null;

    const chemicalTabId =
      info.chemicalTabId !== undefined
        ? info.chemicalTabId
        : (info.tabId ?? null);

    let id = this.tabForElement.get(element);
    if (
      id === undefined &&
      typeof chemicalTabId === "string" &&
      chemicalTabId
    ) {
      id = this.chemicalTabIds.get(chemicalTabId);
    }
    if (id === undefined) id = this.nextTabId++;

    const existed = this.tabs.has(id);
    const previous = this.tabs.get(id) ?? {};
    const tab = {
      windowId: 1,
      kind: "tab",
      url: "",
      title: "",
      favIconUrl: "",
      active: false,
      pinned: false,
      actions: null,
      ...previous,
      ...info,
      id,
      element,
      kind: info.kind ?? previous.kind ?? "tab",
      actions: info.actions ?? previous.actions ?? null,
      chemicalTabId:
        typeof chemicalTabId === "string"
          ? chemicalTabId
          : (previous.chemicalTabId ?? null),
    };
    delete tab.tabId;

    this.tabs.set(id, tab);
    this.tabForElement.set(element, id);
    if (typeof tab.chemicalTabId === "string" && tab.chemicalTabId) {
      this.chemicalTabIds.set(tab.chemicalTabId, id);
    }

    if (!existed) this.notifyTabCreated(id);
    if (this.activeTabId === null || tab.active) this.setActiveTab(id);
    return id;
  }

  setActiveTab(tabId) {
    const id = this.resolveTabId(tabId);
    if (id === null || this.activeTabId === id) return;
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
    } else {
      id = this.resolveTabId(elementOrTabId);
    }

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

  updateFrame(elementOrTabId, changes = {}) {
    let id = null;
    if (elementOrTabId && typeof elementOrTabId === "object") {
      id = this.tabForElement.get(elementOrTabId) ?? null;
    } else {
      id = this.resolveTabId(elementOrTabId);
    }
    if (id === null) return;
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

  tabIdForWindow(win) {
    if (!win) return null;
    for (const tab of this.tabs.values()) {
      try {
        if (tab.element?.contentWindow === win) {
          return tab.kind === "tab" ? tab.id : null;
        }
      } catch {}
    }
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
      favIconUrl: tab.favIconUrl || "",
      active: tab.active ?? this.activeTabId === tab.id,
      pinned: Boolean(tab.pinned),
      status: tab.status ?? "complete",
    };
  }

  allTabs() {
    const out = [];
    for (const id of this.tabs.keys()) {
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
    if (tab?.actions?.go) {
      tab.actions.go(url);
      return;
    }
    const frame = tab?.element?.[Symbol.for("controller frame handle")];
    try {
      const frames = this.controller?.frames ?? [];
      const match = frames.find((f) => f.element === tab?.element) ?? frame;
      if (match?.go) return match.go(url);
    } catch {}
    try {
      if (tab?.element?.contentWindow) {
        tab.element.contentWindow.location.href = url;
      }
    } catch {}
  }

  async createTab(url, options = {}) {
    if (this.tabsAdapter?.createTab) {
      const result = await this.tabsAdapter.createTab(url, options);
      if (typeof result === "number") return result;
      if (typeof result === "string" && result) {
        let id = this.chemicalTabIds.get(result);
        if (id === undefined) {
          id = this.nextTabId++;
          this.chemicalTabIds.set(result, id);
          this.tabs.set(id, {
            id,
            windowId: 1,
            kind: "tab",
            element: null,
            url: String(url ?? ""),
            title: "",
            favIconUrl: "",
            active: Boolean(options.active ?? true),
            pinned: Boolean(options.pinned ?? false),
            status: url ? "loading" : "complete",
            actions: null,
            chemicalTabId: result,
          });
          this.notifyTabCreated(id);
          if (options.active ?? true) this.setActiveTab(id);
        }
        return id;
      }
      return null;
    }
    if (this.onCreateTab) {
      const id = await this.onCreateTab(url, options);
      if (id !== null && id !== undefined) return id;
    }
    return null;
  }

  closeTab(tabId) {
    if (this.tabsAdapter?.closeTab) {
      return this.tabsAdapter.closeTab(this.chemicalIdFor(tabId));
    }
    if (this.onCloseTab) return this.onCloseTab(tabId);
  }

  reloadTab(tabId) {
    if (this.tabsAdapter?.reloadTab) {
      return this.tabsAdapter.reloadTab(this.chemicalIdFor(tabId));
    }
    if (this.onReloadTab) return this.onReloadTab(tabId);
    const tab = this.tabs.get(tabId);
    if (tab?.actions?.reload) {
      tab.actions.reload();
      return;
    }
    try {
      this.tabWindow(tabId)?.location?.reload?.();
    } catch {}
  }

  activateTab(tabId) {
    if (this.tabsAdapter?.activateTab) {
      return this.tabsAdapter.activateTab(this.chemicalIdFor(tabId));
    }
    if (this.onActivateTab) return this.onActivateTab(tabId);
    this.setActiveTab(tabId);
  }

  goBack(tabId) {
    if (this.tabsAdapter?.goBack) {
      return this.tabsAdapter.goBack(this.chemicalIdFor(tabId));
    }
    const tab = this.tabs.get(tabId);
    if (tab?.actions?.back) {
      tab.actions.back();
      return;
    }
    try {
      this.tabWindow(tabId)?.history?.back?.();
    } catch {}
  }

  goForward(tabId) {
    if (this.tabsAdapter?.goForward) {
      return this.tabsAdapter.goForward(this.chemicalIdFor(tabId));
    }
    const tab = this.tabs.get(tabId);
    if (tab?.actions?.forward) {
      tab.actions.forward();
      return;
    }
    try {
      this.tabWindow(tabId)?.history?.forward?.();
    } catch {}
  }
}

export default ExtensionsPlugin;
