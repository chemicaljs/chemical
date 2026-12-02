<script>
  import { untrack } from "svelte";
  import Chemical from "chemicaljs/Chemical";
  import { InternalUrlsPlugin } from "chemicaljs/InternalUrlsPlugin";
  import {
    AddressBar,
    Autocomplete,
    NewTab,
    Tab,
    TabBar,
    TabClose,
    TabFavicon,
    TabFrame,
    Tabs,
    TabTitle,
  } from "chemicaljs/tabs";

  let chemical = $state();
  let ready = $state(false);
  $effect(() => {
    if (chemical) window.chemical = chemical;
  });
  let tabs = $state();
  let orientation = $state("horizontal");
  let installedExtensions = $state([]);
  let extensionsMenuOpen = $state(false);
  let installInput;

  // Chrome-style "pinned" extensions live in the toolbar; the puzzle menu toggles this.
  const PINNED_KEY = "chemical:pinned-extensions";
  const extensionGlyph =
    "M20.5 11H19V7c0-1.1-.9-2-2-2h-4V3.5C13 2.12 11.88 1 10.5 1S8 2.12 8 3.5V5H4c-1.1 0-2 .9-2 2v3.8h1.5c1.49 0 2.7 1.21 2.7 2.7s-1.21 2.7-2.7 2.7H2V20c0 1.1.9 2 2 2h3.8v-1.5c0-1.49 1.21-2.7 2.7-2.7s2.7 1.21 2.7 2.7V22H17c1.1 0 2-.9 2-2v-4h1.5c1.38 0 2.5-1.12 2.5-2.5S21.88 11 20.5 11z";
  const pinGlyph =
    "M16 9V4h1c.55 0 1-.45 1-1s-.45-1-1-1H7c-.55 0-1 .45-1 1s.45 1 1 1h1v5c0 1.66-1.34 3-3 3v2h5v6h2v-6h5v-2c-1.66 0-3-1.34-3-3z";

  function loadPinned() {
    try {
      const ids = JSON.parse(localStorage.getItem(PINNED_KEY) ?? "[]");
      return Array.isArray(ids) ? ids : [];
    } catch {
      return [];
    }
  }
  let pinnedIds = $state(loadPinned());
  function savePinned() {
    try {
      localStorage.setItem(PINNED_KEY, JSON.stringify(pinnedIds));
    } catch {}
  }
  function isPinned(id) {
    return pinnedIds.includes(id);
  }
  function togglePinned(id) {
    pinnedIds = isPinned(id)
      ? pinnedIds.filter((pinned) => pinned !== id)
      : [...pinnedIds, id];
    savePinned();
  }

  // keep the extension list in sync (the manager notifies on install/enable/etc.)
  $effect(() => {
    if (!ready || !chemical?.extensions) return;
    const sync = () => {
      const list = chemical.extensions.getInstalledExtensions();
      const known = new Set(untrack(() => pinnedIds));
      const added = list.filter((ext) => !known.has(ext.id)).map((ext) => ext.id);
      installedExtensions = list;
      // newly installed extensions show in the toolbar by default
      if (added.length) {
        pinnedIds = [...known, ...added];
        savePinned();
      }
    };
    sync();
    return chemical.extensions.onChange(sync);
  });

  async function toggleExtensionEnabled(ext) {
    try {
      await chemical.extensions.setExtensionEnabled(ext.id, !ext.enabled);
    } catch (err) {
      console.error("Failed to toggle extension", err);
    }
  }

  async function toggleExtensionPopup(ext, anchor) {
    extensionsMenuOpen = false;
    if (!ext.enabled) return;
    if (chemical.extensions.popups?.has?.(ext.id)) {
      chemical.extensions.closePopup(ext.id);
      return;
    }
    if (ext.hasPopup) {
      await chemical.extensions.openPopup(ext.id, undefined, { anchor });
    } else {
      chemical.extensions.clickAction(ext.id);
    }
  }

  async function installExtension(e) {
    const input = e.currentTarget;
    const file = input.files?.[0];
    if (!file) return;
    try {
      await chemical.extensions.installExtension(await file.arrayBuffer(), file.name);
      installedExtensions = chemical.extensions.getInstalledExtensions();
    } catch (err) {
      console.error("Failed to install extension", err);
    }
    input.value = "";
  }

  import About from "./About.svelte";

  const aboutIcon =
    "data:image/svg+xml," +
    encodeURIComponent(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><circle cx="8" cy="8" r="7" fill="#8ab4f8"/><rect x="7.2" y="7" width="1.6" height="5" rx="0.8" fill="#1e1e1e"/><circle cx="8" cy="4.8" r="1" fill="#1e1e1e"/></svg>',
    );

  const internalUrls = new InternalUrlsPlugin({
    routes: {
      about: {
        title: "About Chemical",
        favicon: aboutIcon,
        component: About,
      },
    },
  });
</script>

<Chemical bind:this={chemical} bind:ready plugins={[internalUrls]} extensions />

<svelte:window
  onpointerdown={(e) => {
    if (
      extensionsMenuOpen &&
      !e.target?.closest?.(".extensions-menu, .extensions-toggle")
    ) {
      extensionsMenuOpen = false;
    }
  }}
  onkeydown={(e) => {
    if (e.key === "Escape") extensionsMenuOpen = false;
  }}
/>

<input
  bind:this={installInput}
  class="extension-install-input"
  type="file"
  accept=".crx,.zip"
  aria-label="Install extension"
  onchange={installExtension}
/>

<div class="browser" data-orientation={orientation}>
  <Tabs bind:this={tabs} {chemical} {ready} persist>
    <TabBar class="tab-bar" {orientation}>
      <Tab class="tab">
        <TabFavicon class="favicon">🌐</TabFavicon>
        <TabTitle class="title" />
        <TabClose class="close">✕</TabClose>
      </Tab>
      <NewTab class="new-tab">+</NewTab>
    </TabBar>

    <div class="main">
      <div class="toolbar">
        <button
          type="button"
          onclick={() => tabs.back()}
          disabled={!tabs?.canBack()}
          aria-label="Back"
        >
          ‹
        </button>
        <button
          type="button"
          onclick={() => tabs.forward()}
          disabled={!tabs?.canForward()}
          aria-label="Forward"
        >
          ›
        </button>
        <button
          type="button"
          onclick={() => tabs.reload()}
          disabled={!tabs?.getActiveTab()?.url}
          aria-label="Reload"
        >
          ↻
        </button>

        <div class="address-wrap">
          <AddressBar class="address" placeholder="Search or enter URL" />
          <Autocomplete class="suggestions" />
        </div>

        {#if ready && chemical?.extensions}
          <div class="extension-toolbar">
            {#each installedExtensions.filter((ext) => ext.enabled && isPinned(ext.id)) as ext (ext.id)}
              <button
                type="button"
                class="extension-action"
                aria-label={ext.title || ext.name}
                title={ext.title || ext.name}
                onclick={(e) => toggleExtensionPopup(ext, e.currentTarget)}
              >
                {#if ext.iconUrl}
                  <img src={ext.iconUrl} alt="" />
                {:else}
                  <svg viewBox="0 0 24 24" aria-hidden="true">
                    <path d={extensionGlyph} />
                  </svg>
                {/if}
                {#if ext.badgeText}
                  <span
                    class="extension-badge"
                    style:background-color={ext.badgeColor || "#db4437"}
                    style:color={ext.badgeTextColor || "#fff"}
                  >
                    {ext.badgeText}
                  </span>
                {/if}
              </button>
            {/each}

            <button
              type="button"
              class="extensions-toggle"
              aria-label="Extensions"
              aria-expanded={extensionsMenuOpen}
              title="Extensions"
              onclick={() => (extensionsMenuOpen = !extensionsMenuOpen)}
            >
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <path d={extensionGlyph} />
              </svg>
            </button>

            {#if extensionsMenuOpen}
              <div class="extensions-menu" role="menu" aria-label="Extensions">
                <div class="extensions-menu-title">Extensions</div>
                {#if installedExtensions.length === 0}
                  <div class="extensions-menu-empty">No extensions installed</div>
                {/if}
                {#each installedExtensions as ext (ext.id)}
                  <div class="extension-menu-item" role="menuitem">
                    <span class="extension-menu-icon">
                      {#if ext.iconUrl}
                        <img src={ext.iconUrl} alt="" />
                      {:else}
                        <svg viewBox="0 0 24 24" aria-hidden="true">
                          <path d={extensionGlyph} />
                        </svg>
                      {/if}
                    </span>
                    <span class="extension-menu-text">
                      <span class="extension-menu-name">{ext.name}</span>
                      <span class="extension-menu-sub">
                        {ext.enabled ? `Version ${ext.version}` : "Disabled"}
                      </span>
                    </span>
                    <button
                      type="button"
                      class="extension-menu-button"
                      title={isPinned(ext.id) ? "Hide from toolbar" : "Show in toolbar"}
                      aria-label={isPinned(ext.id) ? "Hide from toolbar" : "Show in toolbar"}
                      onclick={() => togglePinned(ext.id)}
                    >
                      <svg viewBox="0 0 24 24" aria-hidden="true">
                        <path d={pinGlyph} />
                      </svg>
                    </button>
                    <label class="extension-switch" title={ext.enabled ? "Disable" : "Enable"}>
                      <input
                        type="checkbox"
                        checked={ext.enabled}
                        onchange={() => toggleExtensionEnabled(ext)}
                      />
                      <span class="extension-switch-track"></span>
                    </label>
                  </div>
                {/each}
                <div class="extensions-menu-footer">
                  <button type="button" onclick={() => installInput?.click()}>
                    Install extension…
                  </button>
                </div>
              </div>
            {/if}
          </div>
        {/if}

        <button
          type="button"
          onclick={() =>
            (orientation =
              orientation === "vertical" ? "horizontal" : "vertical")}
          aria-label="Toggle tab orientation"
          title="Toggle tab orientation"
        >
          {orientation === "vertical" ? "⬒" : "◧"}
        </button>
        <button
          type="button"
          onclick={() => tabs.go("internal://about")}
          aria-label="Open internal about page"
          title="Open internal://about"
        >
          ℹ
        </button>
        <button
          type="button"
          onclick={() => tabs.togglePin()}
          aria-label="Pin active tab"
          title="Pin active tab"
        >
          📌
        </button>
      </div>

      <TabFrame class="viewport" />
    </div>
  </Tabs>
</div>

<style>
  :global(*, *::before, *::after) {
    box-sizing: border-box;
  }

  :global(body) {
    margin: 0;
    color-scheme: dark;
    background: #1e1e1e;
    color: #e8eaed;
    font-family:
      system-ui,
      -apple-system,
      BlinkMacSystemFont,
      "Segoe UI",
      sans-serif;
    font-size: 13px;
  }

  .browser {
    display: flex;
    flex-direction: column;
    height: 100dvh;
  }

  .browser[data-orientation="vertical"] {
    flex-direction: row;
  }

  .main {
    display: flex;
    flex-direction: column;
    flex: 1;
    min-width: 0;
    min-height: 0;
  }

  .browser :global(.tab-bar) {
    gap: 4px;
    padding: 6px;
    background: #1f2020;
  }

  .browser :global(.tab-bar[data-orientation="vertical"]) {
    width: 220px;
    flex-shrink: 0;
    border-right: 1px solid #333;
  }

  .browser :global(.tab) {
    gap: 6px;
    height: 32px;
    padding: 0 8px;
    border-radius: 10px;
    background: transparent;
    color: #9aa0a6;
    font-size: 12px;
    cursor: default;
  }

  .browser :global(.tab:hover) {
    background: #474747;
  }

  .browser :global(.tab[data-active]) {
    background: #3c3c3c;
    color: #e8eaed;
  }

  .browser :global(.tab-bar[data-orientation="vertical"] .tab[data-pinned]) {
    border: 1px solid rgba(255, 255, 255, 0.14);
  }

  .browser :global(.favicon) {
    width: 16px;
    height: 16px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    font-size: 13px;
    border-radius: 2px;
  }

  .browser :global(.close) {
    width: 18px;
    height: 18px;
    padding: 0;
    border: none;
    border-radius: 50%;
    background: transparent;
    color: inherit;
    font-size: 10px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    opacity: 0.7;
    cursor: pointer;
  }

  .browser :global(.close:hover) {
    opacity: 1;
    background: rgba(255, 255, 255, 0.14);
  }

  .browser :global(.new-tab) {
    width: 28px;
    height: 28px;
    align-self: center;
    padding: 0;
    border: none;
    border-radius: 50%;
    background: transparent;
    color: #9aa0a6;
    font-size: 18px;
    line-height: 1;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
  }

  .browser :global(.new-tab:hover) {
    background: rgba(255, 255, 255, 0.1);
    color: #e8eaed;
  }

  .browser :global(.tab-bar[data-orientation="vertical"] .new-tab) {
    width: 100%;
    height: 32px;
    border-radius: 10px;
    background: rgba(255, 255, 255, 0.06);
    color: #c7c7c7;
  }

  .browser :global(.tab-bar[data-orientation="vertical"] .new-tab:hover) {
    background: rgba(255, 255, 255, 0.12);
    color: #e8eaed;
  }

  .toolbar {
    display: flex;
    align-items: center;
    gap: 4px;
    padding: 6px 8px;
    background: #3c3c3c;
    border-bottom: 1px solid #444746;
  }

  .toolbar button {
    flex-shrink: 0;
    width: 28px;
    height: 28px;
    padding: 0;
    border: none;
    border-radius: 50%;
    background: transparent;
    color: #9aa0a6;
    font-size: 18px;
    line-height: 1;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
  }

  .toolbar button:hover {
    background: rgba(255, 255, 255, 0.08);
    color: #e8eaed;
  }

  .toolbar button:disabled {
    opacity: 0.35;
    cursor: default;
    pointer-events: none;
  }

  .address-wrap {
    position: relative;
    flex: 1;
    min-width: 0;
    display: flex;
    margin: 0 4px;
  }

  .address-wrap :global(.address) {
    flex: 1;
    min-width: 0;
    height: 30px;
    padding: 0 12px;
    border: 1px solid transparent;
    border-radius: 999px;
    background: #282828;
    color: #ffffff;
    font: inherit;
    outline: none;
  }

  .address-wrap :global(.address::placeholder) {
    color: #8e9196;
  }

  .address-wrap :global(.address:focus) {
    background: #2e2e2e;
    border-color: #8ab4f8;
  }

  .address-wrap :global(.suggestions) {
    position: absolute;
    top: calc(100% + 6px);
    left: 0;
    right: 0;
    z-index: 20;
    max-height: 60vh;
    overflow-y: auto;
    overscroll-behavior: contain;
    padding: 4px;
    border: 1px solid #3f3f3f;
    border-radius: 12px;
    background: #252525;
    color: #e8eaed;
    box-shadow: 0 8px 24px rgba(0, 0, 0, 0.45);
  }

  .address-wrap :global(.suggestions li) {
    gap: 10px;
    padding: 6px 10px;
    border-radius: 8px;
    cursor: pointer;
  }

  .address-wrap :global(.suggestions li > *) {
    min-width: 0;
  }

  .address-wrap :global(.suggestions li:hover) {
    background: rgba(255, 255, 255, 0.06);
  }

  .address-wrap :global(.suggestions li[data-active]) {
    background: rgba(255, 255, 255, 0.11);
  }

  .address-wrap :global(.suggestions [data-ac-image]) {
    flex-shrink: 0;
    width: 28px;
    height: 28px;
    border-radius: 6px;
    object-fit: cover;
    background: #333;
  }

  .address-wrap :global(.suggestions [data-ac-title]) {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .address-wrap :global(.suggestions [data-ac-description]) {
    font-size: 11px;
    color: #9aa0a6;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .address-wrap :global(.suggestions [data-ac-result]) {
    flex-shrink: 0;
    margin-left: auto;
    color: #8ab4f8;
    font-weight: 600;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }

  .browser :global(.viewport) {
    flex: 1;
    min-height: 0;
    background: #3c3c3c;
  }

  .browser :global(.viewport iframe) {
    display: block;
    width: 100%;
    height: 100%;
    border: none;
  }

  /* Chrome-style extension toolbar */
  .extension-install-input {
    display: none;
  }

  .toolbar .extension-toolbar {
    position: relative;
    display: flex;
    align-items: center;
    gap: 2px;
    flex-shrink: 0;
    margin-left: auto;
  }

  .toolbar .extension-action,
  .toolbar .extensions-toggle {
    position: relative;
    width: 30px;
    height: 30px;
    padding: 5px;
    border-radius: 7px;
    color: #c4c7c5;
  }

  .toolbar .extension-action img,
  .toolbar .extension-action svg,
  .toolbar .extensions-toggle svg {
    display: block;
    width: 18px;
    height: 18px;
    object-fit: contain;
    fill: currentColor;
  }

  .toolbar .extension-action:hover,
  .toolbar .extensions-toggle:hover,
  .toolbar .extensions-toggle[aria-expanded="true"] {
    background: rgba(255, 255, 255, 0.12);
    color: #ffffff;
  }

  .extension-badge {
    position: absolute;
    right: -3px;
    bottom: -2px;
    min-width: 14px;
    height: 14px;
    padding: 0 3px;
    border-radius: 7px;
    box-shadow: 0 0 0 1px #3c3c3c;
    font-size: 9px;
    font-weight: 600;
    line-height: 14px;
    text-align: center;
  }

  .extensions-menu {
    position: absolute;
    top: calc(100% + 8px);
    right: 0;
    z-index: 40;
    width: 320px;
    padding: 8px 0;
    border: 1px solid #3f4043;
    border-radius: 12px;
    background: #292a2d;
    color: #e8eaed;
    box-shadow: 0 8px 28px rgba(0, 0, 0, 0.45);
    font-size: 13px;
  }

  .extensions-menu::before {
    content: "";
    position: absolute;
    top: -7px;
    right: 11px;
    width: 12px;
    height: 12px;
    background: #292a2d;
    border-top: 1px solid #3f4043;
    border-left: 1px solid #3f4043;
    transform: rotate(45deg);
  }

  .extensions-menu-title {
    padding: 4px 16px 8px;
    font-size: 14px;
    font-weight: 600;
  }

  .extensions-menu-empty {
    padding: 8px 16px;
    color: #9aa0a6;
  }

  .extension-menu-item {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 6px 10px 6px 16px;
  }

  .extension-menu-item:hover {
    background: rgba(255, 255, 255, 0.06);
  }

  .extension-menu-icon {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 24px;
    height: 24px;
    flex-shrink: 0;
  }

  .extension-menu-icon img,
  .extension-menu-icon svg {
    width: 20px;
    height: 20px;
    object-fit: contain;
    fill: #9aa0a6;
  }

  .extension-menu-text {
    display: flex;
    flex-direction: column;
    min-width: 0;
    flex: 1;
  }

  .extension-menu-name {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .extension-menu-sub {
    color: #9aa0a6;
    font-size: 11px;
  }

  .toolbar .extension-menu-button {
    width: 26px;
    height: 26px;
    border-radius: 50%;
  }

  .extension-menu-button svg {
    width: 16px;
    height: 16px;
    fill: currentColor;
  }

  .extension-switch {
    position: relative;
    display: inline-flex;
    align-items: center;
    flex-shrink: 0;
    cursor: pointer;
  }

  .extension-switch input {
    position: absolute;
    width: 0;
    height: 0;
    opacity: 0;
  }

  .extension-switch-track {
    position: relative;
    width: 32px;
    height: 18px;
    border-radius: 9px;
    background: #5f6368;
    transition: background 0.15s;
  }

  .extension-switch-track::after {
    content: "";
    position: absolute;
    top: 2px;
    left: 2px;
    width: 14px;
    height: 14px;
    border-radius: 50%;
    background: #ffffff;
    transition: transform 0.15s;
  }

  .extension-switch input:checked + .extension-switch-track {
    background: #8ab4f8;
  }

  .extension-switch input:checked + .extension-switch-track::after {
    transform: translateX(14px);
  }

  .extensions-menu-footer {
    margin-top: 6px;
    padding: 8px 10px 2px;
    border-top: 1px solid #3f4043;
  }

  .extensions-menu-footer button {
    width: 100%;
    height: 32px;
    border: 0;
    border-radius: 6px;
    background: rgba(255, 255, 255, 0.08);
    color: #e8eaed;
    font: inherit;
    cursor: pointer;
  }

  .extensions-menu-footer button:hover {
    background: rgba(255, 255, 255, 0.14);
  }
</style>
