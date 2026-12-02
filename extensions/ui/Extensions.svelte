<script>
  import { getContext, setContext } from "svelte";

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
  let resolvedReady = $derived(ready ?? tabsCtx?.ready ?? true);
  let manager = $derived(
    resolvedReady ? (resolvedChemical?.extensions ?? null) : null,
  );

  function getStorageKey() {
    if (persist === true) return "chemical:unpinned-extensions";
    return typeof persist === "string" && persist ? persist : null;
  }

  function loadUnpinned() {
    const key = getStorageKey();
    if (!key || typeof localStorage === "undefined") return [];
    try {
      const ids = JSON.parse(localStorage.getItem(key) ?? "[]");
      return Array.isArray(ids) ? ids : [];
    } catch {
      return [];
    }
  }

  let storageKey = $derived(getStorageKey());
  let unpinnedIds = $state(loadUnpinned());
  let list = $state([]);
  let openPopupId = $state(null);
  let installing = $state(false);
  let fileInputEl = $state();
  let popupHost = $state(null);

  const boundaries = new Set();

  let pinned = $derived(
    list.filter((ext) => ext.enabled && !unpinnedIds.includes(ext.id)),
  );

  $effect(() => {
    if (!storageKey || typeof localStorage === "undefined") return;
    try {
      localStorage.setItem(storageKey, JSON.stringify(unpinnedIds));
    } catch {}
  });

  $effect(() => {
    const mgr = manager;
    if (!mgr) {
      list = [];
      openPopupId = null;
      return;
    }

    const syncList = () => {
      list = mgr.getInstalledExtensions();
    };
    const syncPopup = (id) => {
      openPopupId = id ?? null;
    };

    syncList();
    syncPopup(mgr.getOpenPopupId?.() ?? null);

    const offChange = mgr.onChange?.(syncList);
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
    open = false;

    if (manager.isPopupOpen?.(ext.id) || manager.popups?.has?.(ext.id)) {
      manager.closePopup(ext.id);
      return;
    }

    try {
      if (ext.hasPopup) {
        await manager.openPopup(ext.id, undefined, { ...options, anchor });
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
      if (installed?.id) {
        unpinnedIds = unpinnedIds.filter((id) => id !== installed.id);
      }
      list = manager.getInstalledExtensions();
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
      list = manager.getInstalledExtensions();
      onuninstall?.({ id });
    } catch (err) {
      onerror?.(err);
    }
  }

  export async function reload(id) {
    if (!id || !manager) return;
    try {
      await manager.reloadExtension(id);
      list = manager.getInstalledExtensions();
    } catch (err) {
      onerror?.(err);
    }
  }

  export function openFilePicker() {
    fileInputEl?.click();
  }

  export function openMenu() {
    open = true;
  }

  export function closeMenu() {
    open = false;
  }

  export function toggleMenu() {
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
      open = Boolean(value);
    },
    get openPopupId() {
      return openPopupId;
    },
    get installing() {
      return installing;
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

{#if manager}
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