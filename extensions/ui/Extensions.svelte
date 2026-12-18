<script>
  import { getContext, setContext } from "svelte";

  const MAX_CACHED_ICON_LENGTH = 64 * 1024;

  let {
    chemical = undefined,
    ready = undefined,
    persist = true,
    open = $bindable(false),
    accept = ".crx,.zip",
    oninstall = undefined,
    onuninstall = undefined,
    ontoggle = undefined,
    onpin = undefined,
    onerror = undefined,
    children = undefined,
  } = $props();

  const tabsCtx = getContext("chemical:tabs");

  let resolvedChemical = $derived(chemical ?? tabsCtx?.chemical);
  let resolvedReady = $derived(ready ?? tabsCtx?.ready ?? false);
  let manager = $derived(
    resolvedReady ? (resolvedChemical?.extensions ?? null) : null,
  );

  function getUnpinnedKey() {
    if (persist === true) return "chemical:unpinned-extensions";
    return typeof persist === "string" && persist ? persist : null;
  }

  function getCacheKey() {
    if (persist === true) return "chemical:extensions-cache";
    return typeof persist === "string" && persist ? `${persist}:cache` : null;
  }

  function loadUnpinned() {
    const key = getUnpinnedKey();
    if (!key || typeof localStorage === "undefined") return [];
    try {
      const ids = JSON.parse(localStorage.getItem(key) ?? "[]");
      return Array.isArray(ids) ? ids : [];
    } catch {
      return [];
    }
  }

  function loadCachedList() {
    const key = getCacheKey();
    if (!key || typeof localStorage === "undefined") return [];
    try {
      const raw = JSON.parse(localStorage.getItem(key) ?? "[]");
      if (!Array.isArray(raw)) return [];
      return raw.filter((item) => typeof item?.id === "string" && item.id);
    } catch {
      return [];
    }
  }

  function writeCache(items) {
    const key = getCacheKey();
    if (!key || typeof localStorage === "undefined") return;
    const payload = items.map((ext) => ({
      id: ext.id,
      name: ext.name ?? "",
      title: ext.title ?? ext.name ?? "",
      version: ext.version ?? "",
      enabled: Boolean(ext.enabled),
      hasPopup: Boolean(ext.hasPopup),
      iconUrl:
        typeof ext.iconUrl === "string" &&
        ext.iconUrl.startsWith("data:") &&
        ext.iconUrl.length <= MAX_CACHED_ICON_LENGTH
          ? ext.iconUrl
          : "",
      badgeText: ext.badgeText ?? "",
      badgeColor: ext.badgeColor ?? "",
      badgeTextColor: ext.badgeTextColor ?? "",
    }));
    try {
      localStorage.setItem(key, JSON.stringify(payload));
    } catch {
      try {
        localStorage.setItem(
          key,
          JSON.stringify(payload.map((entry) => ({ ...entry, iconUrl: "" }))),
        );
      } catch {}
    }
  }

  let unpinnedKey = $derived(getUnpinnedKey());
  let unpinnedIds = $state(loadUnpinned());
  let list = $state(loadCachedList());
  let openPopupId = $state(null);
  let installing = $state(false);
  let fileInputEl = $state();
  let popupHost = $state(null);
  let triggerEl = null;

  const boundaries = new Set();
  const actionEls = new Map();

  let pinned = $derived(
    list.filter((ext) => ext.enabled && !unpinnedIds.includes(ext.id)),
  );

  function isVisibleAnchor(el) {
    if (!el?.isConnected || typeof el.getBoundingClientRect !== "function") {
      return false;
    }
    const rect = el.getBoundingClientRect();
    return rect.width > 0 || rect.height > 0;
  }

  function resolveAnchor(extId, anchor) {
    if (
      isVisibleAnchor(anchor) &&
      !anchor.closest?.("[data-extensions-menu]")
    ) {
      return anchor;
    }
    const actionEl = actionEls.get(extId);
    if (isVisibleAnchor(actionEl)) return actionEl;
    if (isVisibleAnchor(triggerEl)) return triggerEl;
    return null;
  }

  $effect(() => {
    if (!unpinnedKey || typeof localStorage === "undefined") return;
    try {
      localStorage.setItem(unpinnedKey, JSON.stringify(unpinnedIds));
    } catch {}
  });

  $effect(() => {
    const mgr = manager;
    if (!mgr) {
      if (resolvedReady) {
        list = [];
        openPopupId = null;
      }
      return;
    }

    const syncPopup = (id) => {
      openPopupId = id ?? null;
    };

    refresh();
    syncPopup(mgr.getOpenPopupId?.() ?? null);

    const offChange = mgr.onChange?.(refresh);
    const offPopup = mgr.onPopupChange?.(syncPopup);
    return () => {
      offChange?.();
      offPopup?.();
    };
  });

  $effect(() => {
    const mgr = manager;
    const host = popupHost;
    if (!mgr?.setPopupMount || !host) return;
    return mgr.setPopupMount((iframe, extId, options) => {
      const ext = list.find((item) => item.id === extId) ?? { id: extId };
      return host.mount(ext, iframe, options);
    });
  });

  function refresh() {
    if (!manager) return;
    const next = manager.getInstalledExtensions();
    list = next;
    writeCache(next);
  }

  export function isPinned(id) {
    return !unpinnedIds.includes(id);
  }

  function setPinned(id, nextPinned) {
    const currentlyPinned = isPinned(id);
    if (currentlyPinned === nextPinned) return;
    unpinnedIds = nextPinned
      ? unpinnedIds.filter((item) => item !== id)
      : [...unpinnedIds, id];
    onpin?.({ id, pinned: nextPinned });
  }

  export function pin(id) {
    setPinned(id, true);
  }

  export function unpin(id) {
    setPinned(id, false);
  }

  export function togglePin(id) {
    setPinned(id, !isPinned(id));
  }

  export async function setEnabled(extOrId, enabled) {
    const id = typeof extOrId === "string" ? extOrId : extOrId?.id;
    if (!id || !manager) return;
    try {
      await manager.setExtensionEnabled(id, Boolean(enabled));
      ontoggle?.({ id, enabled: Boolean(enabled) });
    } catch (err) {
      onerror?.(err);
    }
  }

  export async function toggleEnabled(extOrId) {
    const ext =
      typeof extOrId === "string"
        ? list.find((item) => item.id === extOrId)
        : extOrId;
    if (!ext) return;
    return setEnabled(ext.id, !ext.enabled);
  }

  export async function triggerAction(extOrId, anchor, options = {}) {
    const ext =
      typeof extOrId === "string"
        ? list.find((item) => item.id === extOrId)
        : extOrId;
    if (!ext || !ext.enabled || !manager) return;

    const resolvedAnchor = resolveAnchor(ext.id, anchor);
    open = false;

    if (manager.isPopupOpen?.(ext.id) || manager.popups?.has?.(ext.id)) {
      manager.closePopup(ext.id);
      return;
    }

    try {
      if (ext.hasPopup) {
        await manager.openPopup(ext.id, undefined, {
          ...options,
          anchor: resolvedAnchor,
        });
      } else {
        manager.clickAction(ext.id);
      }
    } catch (err) {
      onerror?.(err);
    }
  }

  export function closePopup(id = openPopupId) {
    if (!manager) return;
    if (id) manager.closePopup(id);
    else manager.closeAllPopups?.();
  }

  export async function installFile(file) {
    if (!file || !manager) return null;
    installing = true;
    try {
      const installed = await manager.installExtension(
        await file.arrayBuffer(),
        file.name,
      );
      unpinnedIds = unpinnedIds.filter((id) => id !== installed);
      refresh();
      oninstall?.(installed);
      return installed;
    } catch (err) {
      onerror?.(err);
      return null;
    } finally {
      installing = false;
    }
  }

  export async function uninstall(id) {
    if (!id || !manager) return;
    try {
      await manager.uninstallExtension(id);
      unpinnedIds = unpinnedIds.filter((item) => item !== id);
      refresh();
      onuninstall?.({ id });
    } catch (err) {
      onerror?.(err);
    }
  }

  export async function reload(id) {
    if (!id || !manager) return;
    try {
      await manager.reloadExtension(id);
      refresh();
    } catch (err) {
      onerror?.(err);
    }
  }

  export function openFilePicker() {
    fileInputEl?.click();
  }

  export function openMenu() {
    closePopup();
    open = true;
  }

  export function closeMenu() {
    open = false;
  }

  export function toggleMenu() {
    if (!open) closePopup();
    open = !open;
  }

  export function getExtensions() {
    return list;
  }

  async function handleFileChange(e) {
    const input = e.currentTarget;
    const files = [...(input.files ?? [])];
    input.value = "";
    for (const file of files) {
      await installFile(file);
    }
  }

  setContext("chemical:extensions", {
    get list() {
      return list;
    },
    get pinned() {
      return pinned;
    },
    get open() {
      return open;
    },
    set open(value) {
      const next = Boolean(value);
      if (next) closePopup();
      open = next;
    },
    get openPopupId() {
      return openPopupId;
    },
    get installing() {
      return installing;
    },
    get ready() {
      return Boolean(manager);
    },
    get manager() {
      return manager;
    },
    isPinned,
    pin,
    unpin,
    togglePin,
    setEnabled,
    toggleEnabled,
    triggerAction,
    closePopup,
    installFile,
    uninstall,
    reload,
    openFilePicker,
    openMenu,
    closeMenu,
    toggleMenu,
    registerBoundary(el) {
      if (!el) return () => {};
      boundaries.add(el);
      return () => boundaries.delete(el);
    },
    registerTrigger(el) {
      if (!el) return () => {};
      triggerEl = el;
      boundaries.add(el);
      return () => {
        if (triggerEl === el) triggerEl = null;
        boundaries.delete(el);
      };
    },
    registerAction(id, el) {
      if (!id || !el) return () => {};
      actionEls.set(id, el);
      return () => {
        if (actionEls.get(id) === el) actionEls.delete(id);
      };
    },
    registerPopupHost(host) {
      popupHost = host;
      return () => {
        if (popupHost === host) popupHost = null;
      };
    },
  });
</script>

<svelte:window
  onpointerdown={(e) => {
    if (open && ![...boundaries].some((el) => el.contains(e.target))) {
      open = false;
    }
  }}
  onkeydown={(e) => {
    if (open && e.key === "Escape") open = false;
  }}
  onblur={() => {
    if (open && document.activeElement?.tagName === "IFRAME") {
      open = false;
    }
  }}
/>

{#if !resolvedReady || manager}
  <input
    bind:this={fileInputEl}
    data-extensions-input=""
    type="file"
    {accept}
    multiple
    aria-label="Install extension"
    onchange={handleFileChange}
    style="display:none"
  />
  {@render children?.()}
{/if}
