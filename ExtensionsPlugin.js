import {
  EXTENSIONS_PLUGIN_NAME,
  ExtensionsEngine,
  extensionUrl,
  normalizeExtensionUrl,
  parseExtensionUrl,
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

const DEFAULT_POPUP_WIDTH = 360;
const DEFAULT_POPUP_HEIGHT = 480;
const POPUP_MIN_WIDTH = 160;
const POPUP_MIN_HEIGHT = 60;
const POPUP_MAX_WIDTH = 800;
const POPUP_MAX_HEIGHT = 600;

function normalizeScheme(scheme = "extension") {
  return String(scheme)
    .trim()
    .replace(/:\/?\/?$/, "")
    .toLowerCase();
}

function titleOf(element) {
  try {
    return element?.contentDocument?.title ?? "";
  } catch {
    return "";
  }
}

function hasRenderableContent(body) {
  if (!body) return false;
  if (body.textContent?.trim()) return true;
  return Boolean(
    body.querySelector(
      "canvas, img, svg, video, input, button, select, textarea, iframe",
    ),
  );
}

function measureChildrenBounds(body, win) {
  let maxRight = 0;
  let maxBottom = 0;
  let visible = 0;

  for (const child of body.children) {
    const cs = win.getComputedStyle(child);
    if (cs.display === "none" || cs.position === "fixed") continue;
    const r = child.getBoundingClientRect();
    if (r.width === 0 && r.height === 0) continue;
    visible++;
    const right = r.right + (parseFloat(cs.marginRight) || 0);
    const bottom = r.bottom + (parseFloat(cs.marginBottom) || 0);
    if (right > maxRight) maxRight = right;
    if (bottom > maxBottom) maxBottom = bottom;
  }

  return { maxRight, maxBottom, visible };
}

function measurePopupInitial(iframe, bounds) {
  const doc = iframe?.contentDocument;
  const win = iframe?.contentWindow;
  if (!doc?.documentElement || !win || !hasRenderableContent(doc.body)) {
    return null;
  }

  const html = doc.documentElement;
  const body = doc.body;
  const {
    fixedWidth = null,
    fixedHeight = null,
    minWidth = POPUP_MIN_WIDTH,
    maxWidth = POPUP_MAX_WIDTH,
    minHeight = POPUP_MIN_HEIGHT,
    maxHeight = POPUP_MAX_HEIGHT,
    defaultWidth = DEFAULT_POPUP_WIDTH,
    defaultHeight = DEFAULT_POPUP_HEIGHT,
  } = bounds;

  const prevIframeW = iframe.style.width;
  const prevIframeH = iframe.style.height;

  let width = fixedWidth;
  if (!width) {
    iframe.style.width = `${maxWidth}px`;
    iframe.style.height = `${minHeight}px`;

    const viewportW = iframe.clientWidth || maxWidth;
    const bodyStyle = win.getComputedStyle(body);
    const mLeft = parseFloat(bodyStyle.marginLeft) || 0;
    const mRight = parseFloat(bodyStyle.marginRight) || 0;
    const htmlRect = html.getBoundingClientRect();
    const bodyRect = body.getBoundingClientRect();
    const isAutoCentered =
      mLeft >= 16 &&
      Math.abs(mLeft - mRight) <= 1 &&
      bodyRect.width + mLeft + mRight >= viewportW - 2;
    const bodyMarginX = isAutoCentered ? 0 : mLeft + mRight;

    let rawWidth = 0;
    if (html.scrollWidth > viewportW + 1) {
      rawWidth = html.scrollWidth;
    } else if (htmlRect.width > 16 && htmlRect.width < viewportW - 1) {
      // The page gave <html> its own width. Its scrollWidth is never less
      // than the viewport, so it can't be used here: off-canvas panels
      // (Dark Reader's settings drawers, for one) would size the popup to
      // the maximum width.
      rawWidth = htmlRect.width;
    } else if (
      bodyRect.width > 16 &&
      bodyRect.width + bodyMarginX < viewportW - 1
    ) {
      rawWidth = Math.max(
        bodyRect.width + bodyMarginX,
        body.scrollWidth + bodyMarginX,
      );
    } else {
      const prevBodyW = body.style.width;
      body.style.width = "fit-content";

      const fitRect = body.getBoundingClientRect();
      const fitStyle = win.getComputedStyle(body);
      const fitLeft = parseFloat(fitStyle.marginLeft) || 0;
      const fitRight = parseFloat(fitStyle.marginRight) || 0;
      const fitCentered =
        fitLeft >= 16 &&
        Math.abs(fitLeft - fitRight) <= 1 &&
        fitRect.width + fitLeft + fitRight >= viewportW - 2;
      const fitMarginX = fitCentered ? 0 : fitLeft + fitRight;
      const fitW = Math.max(fitRect.width, body.scrollWidth) + fitMarginX;

      body.style.width = prevBodyW;
      rawWidth = fitW > 16 && fitW < maxWidth - 1 ? fitW : defaultWidth;
    }

    width = Math.ceil(
      Math.max(minWidth, Math.min(maxWidth, rawWidth || defaultWidth)),
    );
  }

  let height = fixedHeight;
  if (!height) {
    iframe.style.width = `${width}px`;
    iframe.style.height = "1px";

    const bodyStyle = win.getComputedStyle(body);
    const mTop = parseFloat(bodyStyle.marginTop) || 0;
    const mBottom = parseFloat(bodyStyle.marginBottom) || 0;
    const padBottom = parseFloat(bodyStyle.paddingBottom) || 0;
    const borderBottom = parseFloat(bodyStyle.borderBottomWidth) || 0;

    const bodyRect = body.getBoundingClientRect();
    const children = measureChildrenBounds(body, win);
    const childBottom =
      children.visible > 0 && children.maxBottom > 16
        ? children.maxBottom + padBottom + borderBottom + mBottom
        : 0;

    const rawHeight = Math.max(
      html.scrollHeight,
      body.scrollHeight + mTop + mBottom,
      bodyRect.bottom + mBottom,
      childBottom,
    );

    height = Math.ceil(
      Math.max(
        minHeight,
        Math.min(maxHeight, rawHeight > 16 ? rawHeight : defaultHeight),
      ),
    );
  }

  iframe.style.width = prevIframeW;
  iframe.style.height = prevIframeH;

  return { width, height };
}

function measurePopupSteady(iframe, bounds, currentSize) {
  const doc = iframe?.contentDocument;
  const win = iframe?.contentWindow;
  if (!doc?.documentElement || !doc.body || !win) return null;

  const html = doc.documentElement;
  const body = doc.body;
  const {
    fixedWidth = null,
    fixedHeight = null,
    minWidth = POPUP_MIN_WIDTH,
    maxWidth = POPUP_MAX_WIDTH,
    minHeight = POPUP_MIN_HEIGHT,
    maxHeight = POPUP_MAX_HEIGHT,
  } = bounds;

  const viewportW = iframe.clientWidth || currentSize.width;
  const viewportH = iframe.clientHeight || currentSize.height;

  const bodyStyle = win.getComputedStyle(body);
  const mTop = parseFloat(bodyStyle.marginTop) || 0;
  const mBottom = parseFloat(bodyStyle.marginBottom) || 0;
  const padBottom = parseFloat(bodyStyle.paddingBottom) || 0;
  const borderBottom = parseFloat(bodyStyle.borderBottomWidth) || 0;
  const bodyRect = body.getBoundingClientRect();

  let width = fixedWidth ?? currentSize.width;
  if (!fixedWidth && html.scrollWidth > viewportW + 1) {
    width = Math.ceil(Math.max(minWidth, Math.min(maxWidth, html.scrollWidth)));
  }

  let height = fixedHeight ?? currentSize.height;
  if (!fixedHeight) {
    const children = measureChildrenBounds(body, win);
    const childBottom =
      children.visible > 0 && children.maxBottom > 16
        ? children.maxBottom + padBottom + borderBottom + mBottom
        : 0;

    const bodyFillsViewport =
      bodyRect.height >= viewportH - 1 && bodyRect.height <= viewportH + 1;

    let rawHeight = viewportH;
    if (!bodyFillsViewport) {
      rawHeight = Math.max(bodyRect.bottom + mBottom, childBottom);
    } else if (body.scrollHeight > body.clientHeight + 1) {
      rawHeight = body.scrollHeight + mTop + mBottom;
    } else if (childBottom > viewportH + 1) {
      rawHeight = childBottom;
    }

    height = Math.ceil(
      Math.max(minHeight, Math.min(maxHeight, rawHeight || viewportH)),
    );
  }

  return { width, height };
}

export class ExtensionsPlugin extends ExtensionsEngine {
  name = EXTENSIONS_PLUGIN_NAME;

  constructor(options = {}) {
    const {
      host = {},
      controller = null,
      scheme = "extension",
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

    this.scheme = normalizeScheme(scheme);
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

  parseUrl(rawUrl) {
    if (!rawUrl) return null;
    const str = String(rawUrl).trim();

    if (str.toLowerCase().startsWith(`${this.scheme}://`)) {
      try {
        const u = new URL(str);
        const extId = u.hostname.toLowerCase();
        if (!extId) return null;
        return {
          extId,
          path: u.pathname.replace(/^\/+/, ""),
          search: u.search,
          hash: u.hash,
        };
      } catch {
        return null;
      }
    }

    return parseExtensionUrl(str);
  }

  isExtensionUrl(rawUrl) {
    return Boolean(this.parseUrl(rawUrl));
  }

  displayUrl(rawUrl) {
    if (!rawUrl) return "";
    const str = String(rawUrl).trim();
    const parsed = this.parseUrl(str);
    if (!parsed) return str;
    return `${this.scheme}://${parsed.extId}/${parsed.path}${parsed.search}${parsed.hash}`;
  }

  resolveUrl(rawUrl) {
    if (!rawUrl) return "";
    const str = String(rawUrl).trim();
    const parsed = this.parseUrl(str);
    if (!parsed) return normalizeExtensionUrl(str);
    return `${extensionUrl(parsed.extId, parsed.path)}${parsed.search}${parsed.hash}`;
  }

  getExtensionIcon(rawUrl) {
    const extId = this.parseUrl(rawUrl)?.extId;
    if (!extId) return "";
    return (
      super.getInstalledExtensions().find((ext) => ext.id === extId)
        ?.iconUrl || ""
    );
  }

  getInstalledExtensions(tabId) {
    return super.getInstalledExtensions(tabId).map((ext) => ({
      ...ext,
      optionsUrl: ext.optionsUrl ? this.displayUrl(ext.optionsUrl) : null,
      popupUrl: ext.popupUrl ? this.displayUrl(ext.popupUrl) : null,
    }));
  }

  async installExtension(buffer, filename) {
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

  bindPopupWindowClose(iframe, extId) {
    const closePopup = () => this.closePopup(extId);
    const patch = () => {
      const win = iframe.contentWindow;
      for (const target of [win, win?.Window?.prototype]) {
        if (!target) continue;
        try {
          Object.defineProperty(target, "close", {
            value: closePopup,
            configurable: true,
            writable: true,
          });
        } catch {}
      }
    };

    iframe.addEventListener("load", patch);
    patch();
    return () => {
      iframe.removeEventListener("load", patch);
    };
  }

  observePopupSize(iframe, onResize, options = {}) {
    let disposed = false;
    let measured = false;
    let rafId = 0;
    let lastSize = { width: 0, height: 0 };
    let ro = null;
    let initMo = null;

    const getBounds = () =>
      typeof options === "function" ? options() : options;

    const disconnectDoc = () => {
      ro?.disconnect();
      ro = null;
      initMo?.disconnect();
      initMo = null;
    };

    const startSteadyObserver = (doc) => {
      if (disposed || ro || typeof ResizeObserver === "undefined") return;
      ro = new ResizeObserver(() => scheduleSteady());
      ro.observe(doc.body);
      for (const child of doc.body.children) {
        ro.observe(child);
      }
    };

    const applySize = (size) => {
      if (
        Math.abs(size.width - lastSize.width) > 1 ||
        Math.abs(size.height - lastSize.height) > 1
      ) {
        lastSize = size;
        onResize(size);
      }
    };

    const runInitial = () => {
      rafId = 0;
      if (disposed || measured) return;
      try {
        const size = measurePopupInitial(iframe, getBounds());
        if (!size) return;
        measured = true;
        initMo?.disconnect();
        initMo = null;
        applySize(size);
        const doc = iframe.contentDocument;
        if (doc?.body) {
          requestAnimationFrame(() => {
            if (!disposed) startSteadyObserver(doc);
          });
        }
      } catch {}
    };

    const runSteady = () => {
      rafId = 0;
      if (disposed || !measured) return;
      try {
        const size = measurePopupSteady(iframe, getBounds(), lastSize);
        if (size) applySize(size);
      } catch {}
    };

    const scheduleInitial = () => {
      if (disposed || measured || rafId) return;
      rafId = requestAnimationFrame(runInitial);
    };

    const scheduleSteady = () => {
      if (disposed || !measured || rafId) return;
      rafId = requestAnimationFrame(runSteady);
    };

    const onWindowResize = () => {
      if (measured) scheduleSteady();
    };

    const attachDoc = () => {
      if (disposed) return;
      disconnectDoc();
      try {
        const doc = iframe.contentDocument;
        if (!doc?.documentElement || !doc.body) return;
        if (
          doc.location?.href === "about:blank" &&
          !hasRenderableContent(doc.body)
        ) {
          return;
        }

        runInitial();

        if (!measured) {
          initMo = new MutationObserver(() => scheduleInitial());
          initMo.observe(doc.body, { childList: true, subtree: true });
        }

        doc.fonts?.ready
          ?.then?.(() => {
            if (measured) scheduleSteady();
            else scheduleInitial();
          })
          .catch?.(() => {});
      } catch {}
    };

    iframe.addEventListener("load", attachDoc);
    window.addEventListener("resize", onWindowResize);
    if (iframe.contentDocument?.readyState === "complete") {
      attachDoc();
    }

    return () => {
      disposed = true;
      cancelAnimationFrame(rafId);
      iframe.removeEventListener("load", attachDoc);
      window.removeEventListener("resize", onWindowResize);
      disconnectDoc();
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
    this.closeAllPopups();

    const customMount =
      typeof options.mount === "function" ? options.mount : this.popupMount;

    if (customMount) {
      const iframe = document.createElement("iframe");
      iframe.style.cssText = "width:100%;height:100%;border:0;display:block;";
      const mountCleanup = customMount(iframe, extId, options) ?? null;
      const unbindClose = this.bindPopupWindowClose(iframe, extId);
      const cleanup = () => {
        unbindClose();
        mountCleanup?.();
      };
      const ok = await this.mountExtensionPopup(iframe, extId, tid);
      if (!ok) {
        cleanup();
        iframe.remove();
        return false;
      }
      this.popups.set(extId, { element: iframe, cleanup });
      this.notifyPopupChange();
      return true;
    }

    const fixedWidth = options.width
      ? Number.parseInt(String(options.width), 10) || null
      : null;
    const fixedHeight = options.height
      ? Number.parseInt(String(options.height), 10) || null
      : null;
    const anchor = options.anchor?.getBoundingClientRect
      ? options.anchor
      : null;
    const gap = 8;

    const getAnchorRect = () => {
      if (!anchor?.isConnected) return null;
      const rect = anchor.getBoundingClientRect();
      return rect.width > 0 || rect.height > 0 ? rect : null;
    };

    const root = document.createElement("div");
    root.className = "chemical-extension-popup";
    root.dataset.extId = extId;
    root.setAttribute("role", "dialog");
    root.setAttribute("aria-label", `${extId} popup`);
    Object.assign(root.style, {
      position: "fixed",
      zIndex: "2147483647",
      boxSizing: "border-box",
      maxWidth: "calc(100vw - 16px)",
      maxHeight: "calc(100vh - 16px)",
      background: "#fff",
      border: "1px solid #dadce0",
      boxShadow: "0 4px 16px rgba(0,0,0,.2), 0 1px 2px rgba(0,0,0,.1)",
      overflow: "hidden",
      display: "flex",
      flexDirection: "column",
      fontFamily: "system-ui, -apple-system, sans-serif",
      visibility: fixedWidth && fixedHeight ? "visible" : "hidden",
      pointerEvents: fixedWidth && fixedHeight ? "auto" : "none",
    });

    const body = document.createElement("div");
    Object.assign(body.style, {
      flex: "1",
      minHeight: "0",
      overflow: "hidden",
      background: "#fff",
    });
    const iframe = document.createElement("iframe");
    iframe.style.cssText =
      "width:100%;height:100%;border:0;display:block;background:#fff";
    body.appendChild(iframe);
    root.appendChild(body);
    (this.popupRoot ?? document.body).appendChild(root);

    const getChromeSize = () => ({
      w: Math.max(0, root.offsetWidth - body.offsetWidth),
      h: Math.max(0, root.offsetHeight - body.offsetHeight),
    });

    const getBounds = () => {
      const rect = getAnchorRect();
      const chrome = getChromeSize();
      const maxWidth = Math.min(
        POPUP_MAX_WIDTH,
        window.innerWidth - 16 - chrome.w,
      );
      const availBelow = rect
        ? window.innerHeight - rect.bottom - gap - 8
        : window.innerHeight - 24;
      const availAbove = rect ? rect.top - gap - 8 : 0;
      const maxHeight = Math.min(
        POPUP_MAX_HEIGHT,
        Math.max(POPUP_MIN_HEIGHT, Math.max(availBelow, availAbove) - chrome.h),
      );
      return { fixedWidth, fixedHeight, maxWidth, maxHeight };
    };

    const applyLayout = (contentW, contentH) => {
      const rect = getAnchorRect();
      const chrome = getChromeSize();
      const w = contentW + chrome.w;
      const h = contentH + chrome.h;

      root.style.width = `${w}px`;
      root.style.height = `${h}px`;

      if (rect) {
        const availBelow = window.innerHeight - rect.bottom - gap - 8;
        const availAbove = rect.top - gap - 8;
        const openAbove = availBelow < h && availAbove > availBelow;
        const clampedH = Math.min(
          h,
          Math.max(POPUP_MIN_HEIGHT, openAbove ? availAbove : availBelow),
        );
        const left = Math.round(
          Math.max(8, Math.min(rect.right - w, window.innerWidth - w - 8)),
        );
        const top = Math.round(
          openAbove
            ? Math.max(8, rect.top - gap - clampedH)
            : Math.min(rect.bottom + gap, window.innerHeight - clampedH - 8),
        );
        root.style.top = `${top}px`;
        root.style.left = `${left}px`;
        root.style.right = "auto";
        root.style.height = `${clampedH}px`;
      } else {
        root.style.top = "12px";
        root.style.left = "auto";
        root.style.right = "12px";
      }
    };

    const initialBounds = getBounds();
    applyLayout(
      fixedWidth ?? initialBounds.maxWidth,
      fixedHeight ?? POPUP_MIN_HEIGHT,
    );

    const unbindClose = this.bindPopupWindowClose(iframe, extId);
    let stopObserve = null;
    let revealTimer = 0;
    let revealed = Boolean(fixedWidth && fixedHeight);

    const reveal = () => {
      if (revealed) return;
      revealed = true;
      root.style.visibility = "visible";
      root.style.pointerEvents = "auto";
      try {
        iframe.contentWindow?.focus?.();
      } catch {}
    };

    if (!revealed) {
      revealTimer = setTimeout(() => {
        applyLayout(
          fixedWidth ?? DEFAULT_POPUP_WIDTH,
          fixedHeight ?? DEFAULT_POPUP_HEIGHT,
        );
        reveal();
      }, 2000);

      stopObserve = this.observePopupSize(
        iframe,
        ({ width: w, height: h }) => {
          clearTimeout(revealTimer);
          applyLayout(w, h);
          reveal();
        },
        getBounds,
      );
    }

    const onPointerDown = (e) => {
      if (
        root.contains(e.target) ||
        (anchor?.isConnected && anchor.contains?.(e.target))
      ) {
        return;
      }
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
      clearTimeout(revealTimer);
      unbindClose();
      stopObserve?.();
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
      entry.element.tagName === "IFRAME"
        ? entry.element
        : entry.element.querySelector("iframe");
    try {
      if (iframe) this.unmountExtensionPopup(iframe);
      entry.cleanup?.();
    } finally {
      entry.element.remove();
      this.notifyPopupChange();
    }
  }

  closeAllPopups() {
    for (const id of [...this.popups.keys()]) {
      this.closePopup(id);
    }
  }

  attachTabs(adapter) {
    this.tabsAdapter = adapter ?? null;
    if (this.tabsAdapter?.activeId) {
      this.setActiveTab(this.tabsAdapter.activeId);
    }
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

  registerFrame(element, { chemicalTabId = null, ...info } = {}) {
    if (!element) return null;

    const chemicalId =
      typeof chemicalTabId === "string" && chemicalTabId ? chemicalTabId : null;
    const id =
      this.tabForElement.get(element) ??
      (chemicalId && this.chemicalTabIds.get(chemicalId)) ??
      this.nextTabId++;

    const existed = this.tabs.has(id);
    const previous = this.tabs.get(id);
    const tab = {
      windowId: 1,
      kind: "tab",
      url: "",
      title: "",
      favIconUrl: "",
      active: false,
      pinned: false,
      ...previous,
      ...info,
      actions: info.actions ?? previous?.actions ?? null,
      id,
      element,
      chemicalTabId: chemicalId ?? previous?.chemicalTabId ?? null,
    };

    this.tabs.set(id, tab);
    this.tabForElement.set(element, id);
    if (tab.chemicalTabId) this.chemicalTabIds.set(tab.chemicalTabId, id);

    if (!existed) this.notifyTabCreated(id);
    // The tab strip may have told us which tab is active before its frame
    // registered (restored sessions do), so honour that over first-come.
    const adapterActive = this.tabsAdapter?.activeId;
    const isAdapterActive =
      adapterActive != null && tab.chemicalTabId === adapterActive;
    if (this.activeTabId === null || tab.active || isAdapterActive) {
      this.setActiveTab(id);
    }
    return id;
  }

  setActiveTab(tabId) {
    const id = this.resolveTabId(tabId);
    if (id === null || this.activeTabId === id) return;
    const previous = this.tabs.get(this.activeTabId);
    if (previous) previous.active = false;
    const hadActive = this.activeTabId !== null;
    this.activeTabId = id;
    const tab = this.tabs.get(id);
    if (tab) tab.active = true;
    if (hadActive) this.closeAllPopups();
    this.notifyTabActivated(id, tab?.windowId ?? 1);
  }

  unregisterFrame(elementOrTabId) {
    const id = this.resolveTabId(elementOrTabId);
    if (id === null) return;
    const tab = this.tabs.get(id);
    if (tab.chemicalTabId) this.chemicalTabIds.delete(tab.chemicalTabId);
    this.tabs.delete(id);
    if (this.activeTabId === id) this.activeTabId = null;
    this.notifyTabRemoved(id, tab.windowId ?? 1);
    if (this.activeTabId === null && this.tabsAdapter?.activeId) {
      this.setActiveTab(this.tabsAdapter.activeId);
    }
  }

  updateFrame(elementOrTabId, changes = {}) {
    const id = this.resolveTabId(elementOrTabId);
    const tab = id === null ? null : this.tabs.get(id);
    if (!tab) return;
    const normalized =
      typeof changes.url === "string" && changes.url
        ? { ...changes, url: this.resolveUrl(changes.url) }
        : changes;
    Object.assign(tab, normalized);
    this.notifyTabUpdated(id, normalized);
  }

  resolveTabId(tabId) {
    if (tabId && typeof tabId === "object") {
      const id = this.tabForElement.get(tabId);
      return this.tabs.has(id) ? id : null;
    }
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
    return (id !== null && this.tabs.get(id)?.chemicalTabId) || tabId;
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
    return [...this.tabs.keys()].map((id) => this.tabInfo(id));
  }

  tabWindow(tabId) {
    try {
      return this.tabs.get(tabId)?.element?.contentWindow ?? null;
    } catch {
      return null;
    }
  }

  navigateTab(tabId, url) {
    const displayUrl = this.displayUrl(url);
    if (this.tabsAdapter?.navigateTab) {
      this.tabsAdapter.navigateTab(this.chemicalIdFor(tabId), displayUrl);
      return;
    }
    if (this.onNavigate) return this.onNavigate(tabId, displayUrl);
    if (tabId === null) return this.createTab(displayUrl, { active: true });

    const tab = this.tabs.get(tabId);
    if (tab?.actions?.go) {
      tab.actions.go(displayUrl);
      return;
    }
    const frame = this.controller?.frames?.find(
      (f) => f.element === tab?.element,
    );
    if (frame) {
      frame.go(this.resolveUrl(url));
      return;
    }
    try {
      tab.element.contentWindow.location.href = this.resolveUrl(url);
    } catch {}
  }

  async createTab(url, options = {}) {
    const active = options.active ?? true;
    if (active) this.closeAllPopups();
    const displayUrl = this.displayUrl(url);

    if (!this.tabsAdapter?.createTab) {
      return (await this.onCreateTab?.(displayUrl, options)) ?? null;
    }

    const result = await this.tabsAdapter.createTab(displayUrl, options);
    if (typeof result === "number") return result;
    if (typeof result !== "string" || !result) return null;

    let id = this.chemicalTabIds.get(result);
    if (id !== undefined) return id;

    id = this.nextTabId++;
    const proxyUrl = this.resolveUrl(url);
    this.chemicalTabIds.set(result, id);
    this.tabs.set(id, {
      id,
      windowId: 1,
      kind: "tab",
      element: null,
      url: proxyUrl,
      title: "",
      favIconUrl: "",
      active,
      pinned: Boolean(options.pinned),
      status: proxyUrl ? "loading" : "complete",
      actions: null,
      chemicalTabId: result,
    });
    this.notifyTabCreated(id);
    if (active) this.setActiveTab(id);
    return id;
  }

  closeTab(tabId) {
    if (this.tabsAdapter?.closeTab) {
      return this.tabsAdapter.closeTab(this.chemicalIdFor(tabId));
    }
    return this.onCloseTab?.(tabId);
  }

  reloadTab(tabId) {
    if (this.tabsAdapter?.reloadTab) {
      return this.tabsAdapter.reloadTab(this.chemicalIdFor(tabId));
    }
    if (this.onReloadTab) return this.onReloadTab(tabId);
    const actions = this.tabs.get(tabId)?.actions;
    if (actions?.reload) return actions.reload();
    try {
      this.tabWindow(tabId)?.location.reload();
    } catch {}
  }

  activateTab(tabId) {
    this.closeAllPopups();
    if (this.tabsAdapter?.activateTab) {
      return this.tabsAdapter.activateTab(this.chemicalIdFor(tabId));
    }
    if (this.onActivateTab) return this.onActivateTab(tabId);
    this.setActiveTab(tabId);
  }

  goBack(tabId) {
    this.historyStep(tabId, -1);
  }

  goForward(tabId) {
    this.historyStep(tabId, 1);
  }

  historyStep(tabId, delta) {
    const adapterMethod = delta < 0 ? "goBack" : "goForward";
    if (this.tabsAdapter?.[adapterMethod]) {
      return this.tabsAdapter[adapterMethod](this.chemicalIdFor(tabId));
    }
    const action = this.tabs.get(tabId)?.actions?.[delta < 0 ? "back" : "forward"];
    if (action) return action();
    try {
      this.tabWindow(tabId)?.history.go(delta);
    } catch {}
  }
}

export default ExtensionsPlugin;
