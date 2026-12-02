<script>
  import Chemical from "chemicaljs/Chemical";
  import { InternalUrlsPlugin } from "chemicaljs/InternalUrlsPlugin";
  import { WebStorePlugin } from "chemicaljs/WebStorePlugin";
  import {
    AddressBar,
    Autocomplete,
    ExtensionActions,
    ExtensionBadge,
    ExtensionIcon,
    ExtensionInstall,
    ExtensionList,
    ExtensionName,
    ExtensionPin,
    ExtensionPopup,
    ExtensionRemove,
    Extensions,
    ExtensionsMenu,
    ExtensionsTrigger,
    ExtensionToggle,
    NewTab,
    Tab,
    TabBar,
    TabClose,
    TabFavicon,
    TabFrame,
    Tabs,
    TabTitle,
  } from "chemicaljs/tabs";
  import About from "./About.svelte";
  import ExtensionsPage from "./ExtensionsPage.svelte";

  const WEBSTORE_URL = "https://chromewebstore.google.com";

  const aboutIcon =
    "data:image/svg+xml," +
    encodeURIComponent(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><circle cx="8" cy="8" r="7" fill="#8ab4f8"/><rect x="7.2" y="7" width="1.6" height="5" rx="0.8" fill="#1e1e1e"/><circle cx="8" cy="4.8" r="1" fill="#1e1e1e"/></svg>',
    );

  const extensionsIcon =
    "data:image/svg+xml," +
    encodeURIComponent(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><path fill="#8ab4f8" d="M6.5 2a1.5 1.5 0 0 1 1.5 1.5V4h2.5A1.5 1.5 0 0 1 12 5.5V8h.5a1.5 1.5 0 0 1 0 3H12v2.5a1.5 1.5 0 0 1-1.5 1.5H8v-.5a1.5 1.5 0 0 0-3 0v.5H3.5A1.5 1.5 0 0 1 2 13.5V11h.5a1.5 1.5 0 0 0 0-3H2V5.5A1.5 1.5 0 0 1 3.5 4H5v-.5A1.5 1.5 0 0 1 6.5 2Z"/></svg>',
    );

  const internalUrls = new InternalUrlsPlugin({
    routes: {
      about: {
        title: "About Chemical",
        favicon: aboutIcon,
        component: About,
      },
      extensions: {
        title: "Extensions",
        favicon: extensionsIcon,
        component: ExtensionsPage,
      },
    },
  });

  let chemical = $state();
  let ready = $state(false);
  let tabs = $state();
  let orientation = $state("horizontal");
  let extensionsOpen = $state(false);

  async function openPage(url) {
    extensionsOpen = false;
    const created = await chemical?.extensions?.createTab?.(url, {
      active: true,
    });
    if (created === null || created === undefined) {
      tabs?.go(url);
    }
  }
</script>

<Chemical
  bind:this={chemical}
  bind:ready
  plugins={[internalUrls, WebStorePlugin]}
  extensions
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

        <div class="extensions-wrap">
          <Extensions bind:open={extensionsOpen}>
            <ExtensionActions class="extension-action">
              <ExtensionIcon class="extension-action-icon">🧩</ExtensionIcon>
              <ExtensionBadge class="extension-badge" />
            </ExtensionActions>

            <ExtensionsTrigger class="extensions-toggle">🧩</ExtensionsTrigger>

            <ExtensionsMenu class="extensions-menu">
              <div class="extensions-menu-title">Extensions</div>

              <ExtensionList class="extension-item">
                {#snippet empty()}
                  <div class="extensions-empty">No extensions installed</div>
                {/snippet}
                {#snippet children(ext, actions)}
                  <button
                    type="button"
                    class="extension-main"
                    disabled={!ext.enabled}
                    onclick={(e) => actions.trigger(e.currentTarget)}
                  >
                    <ExtensionIcon class="extension-icon">🧩</ExtensionIcon>
                    <span class="extension-text">
                      <ExtensionName class="extension-name" />
                      <span class="extension-sub">
                        {ext.enabled ? `v${ext.version}` : "Disabled"}
                      </span>
                    </span>
                  </button>
                  {#if ext.optionsUrl}
                    <button
                      type="button"
                      class="extension-icon-btn"
                      disabled={!ext.enabled}
                      title="Extension options"
                      aria-label="Extension options"
                      onclick={() => openPage(ext.optionsUrl)}
                    >
                      ⚙
                    </button>
                  {/if}
                  <ExtensionPin class="extension-icon-btn">📌</ExtensionPin>
                  <ExtensionToggle class="extension-switch" />
                  <ExtensionRemove class="extension-icon-btn">
                    ✕
                  </ExtensionRemove>
                {/snippet}
              </ExtensionList>

              <div class="extensions-footer">
                <button
                  type="button"
                  class="extensions-menu-link"
                  onclick={() => openPage("internal://extensions")}
                >
                  <span>Manage extensions</span>
                </button>
                <button
                  type="button"
                  class="extensions-menu-link"
                  onclick={() => openPage(WEBSTORE_URL)}
                >
                  <span>Chrome Web Store</span>
                  <span class="link-arrow">↗</span>
                </button>
                <ExtensionInstall class="extension-install">
                  {#snippet children(installing)}
                    {installing ? "Installing…" : "Install from file…"}
                  {/snippet}
                </ExtensionInstall>
              </div>
            </ExtensionsMenu>

            <ExtensionPopup class="extension-popup" />
          </Extensions>
        </div>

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
        <button
          type="button"
          onclick={() => tabs.toggleDevtools()}
          data-open={tabs?.isDevtoolsOpen() || undefined}
          aria-label="Toggle DevTools"
          title="Toggle DevTools"
        >
          &lt;/&gt;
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

  .toolbar > button,
  .extensions-wrap :global(.extension-action),
  .extensions-wrap :global(.extensions-toggle) {
    flex-shrink: 0;
    width: 28px;
    height: 28px;
    padding: 0;
    border: none;
    border-radius: 8px;
    background: transparent;
    color: #9aa0a6;
    font-size: 16px;
    line-height: 1;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
  }

  .toolbar > button:hover,
  .extensions-wrap :global(.extension-action:hover),
  .extensions-wrap :global(.extension-action[data-open]),
  .extensions-wrap :global(.extensions-toggle:hover),
  .extensions-wrap :global(.extensions-toggle[data-open]) {
    background: rgba(255, 255, 255, 0.1);
    color: #e8eaed;
  }

  .toolbar > button:disabled {
    opacity: 0.35;
    cursor: default;
    pointer-events: none;
  }

  .extensions-wrap {
    position: relative;
    display: inline-flex;
    align-items: center;
    gap: 2px;
    flex-shrink: 0;
  }

  .extensions-wrap :global(.extension-action-icon) {
    width: 18px;
    height: 18px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
  }

  .extensions-wrap :global(.extension-badge) {
    position: absolute;
    right: -3px;
    bottom: -2px;
    min-width: 14px;
    height: 14px;
    padding: 0 3px;
    border-radius: 7px;
    background: #db4437;
    color: #ffffff;
    box-shadow: 0 0 0 1px #3c3c3c;
    font-size: 9px;
    font-weight: 600;
    line-height: 14px;
    text-align: center;
    pointer-events: none;
  }

  .extensions-wrap :global(.extensions-menu) {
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
  }

  .extensions-wrap :global(.extensions-menu[data-dragover]) {
    border-color: #8ab4f8;
  }

  .extensions-menu-title {
    padding: 4px 16px 8px;
    font-size: 14px;
    font-weight: 600;
  }

  .extensions-empty {
    padding: 8px 16px;
    color: #9aa0a6;
  }

  .extensions-wrap :global(.extension-item) {
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 6px 10px 6px 14px;
  }

  .extensions-wrap :global(.extension-item:hover) {
    background: rgba(255, 255, 255, 0.06);
  }

  .extension-main {
    display: flex;
    align-items: center;
    gap: 10px;
    flex: 1;
    min-width: 0;
    padding: 0;
    border: 0;
    background: transparent;
    color: inherit;
    font: inherit;
    text-align: left;
    cursor: pointer;
  }

  .extension-main:disabled {
    cursor: default;
  }

  .extensions-wrap :global(.extension-icon) {
    width: 20px;
    height: 20px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
  }

  .extension-text {
    display: flex;
    flex-direction: column;
    min-width: 0;
    flex: 1;
  }

  .extension-sub {
    font-size: 11px;
    color: #9aa0a6;
  }

  .extensions-wrap :global(.extension-icon-btn) {
    width: 26px;
    height: 26px;
    padding: 0;
    border: none;
    border-radius: 6px;
    background: transparent;
    color: #9aa0a6;
    font-size: 12px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
  }

  .extensions-wrap
    :global(.extension-icon-btn[data-extension-pin]:not([data-pinned])) {
    opacity: 0.4;
  }

  .extensions-wrap :global(.extension-icon-btn:hover) {
    opacity: 1;
    background: rgba(255, 255, 255, 0.1);
    color: #e8eaed;
  }

  .extensions-wrap :global(.extension-icon-btn:disabled) {
    opacity: 0.3;
    cursor: default;
    pointer-events: none;
  }

  .extensions-wrap :global(.extension-switch) {
    position: relative;
    flex-shrink: 0;
    width: 32px;
    height: 18px;
    padding: 0;
    border: 0;
    border-radius: 9px;
    background: #5f6368;
    cursor: pointer;
    transition: background 0.15s;
  }

  .extensions-wrap :global(.extension-switch::after) {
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

  .extensions-wrap :global(.extension-switch[data-enabled]) {
    background: #8ab4f8;
  }

  .extensions-wrap :global(.extension-switch[data-enabled]::after) {
    transform: translateX(14px);
  }

  .extensions-footer {
    display: flex;
    flex-direction: column;
    gap: 4px;
    margin-top: 6px;
    padding: 8px 10px 2px;
    border-top: 1px solid #3f4043;
  }

  .extensions-menu-link {
    display: flex;
    align-items: center;
    justify-content: space-between;
    width: 100%;
    height: 30px;
    padding: 0 10px;
    border: 0;
    border-radius: 8px;
    background: transparent;
    color: #e8eaed;
    font: inherit;
    text-align: left;
    cursor: pointer;
  }

  .extensions-menu-link:hover {
    background: rgba(255, 255, 255, 0.08);
  }

  .link-arrow {
    color: #9aa0a6;
    font-size: 12px;
  }

  .extensions-wrap :global(.extension-install) {
    width: 100%;
    height: 32px;
    margin-top: 4px;
    border: 0;
    border-radius: 8px;
    background: rgba(255, 255, 255, 0.08);
    color: #e8eaed;
    font: inherit;
    cursor: pointer;
  }

  .extensions-wrap :global(.extension-install:hover) {
    background: rgba(255, 255, 255, 0.14);
  }

  .extensions-wrap :global(.extension-popup) {
    border: 1px solid #3f4043;
    border-radius: 12px;
    background: #ffffff;
    box-shadow: 0 12px 32px rgba(0, 0, 0, 0.45);
    overflow: hidden;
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
</style>
