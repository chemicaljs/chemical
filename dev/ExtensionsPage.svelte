<script>
  const WEBSTORE_URL = "https://chromewebstore.google.com";

  let { chemical, openTab } = $props();

  let manager = $derived(chemical?.extensions ?? null);
  let list = $state([]);
  let query = $state("");
  let installing = $state(false);
  let dragover = $state(false);
  let error = $state("");
  let fileInput = $state();

  let filtered = $derived.by(() => {
    const q = query.trim().toLowerCase();
    if (!q) return list;
    return list.filter(
      (ext) =>
        ext.name?.toLowerCase().includes(q) ||
        ext.description?.toLowerCase().includes(q) ||
        ext.id?.toLowerCase().includes(q),
    );
  });

  $effect(() => {
    const mgr = manager;
    if (!mgr) {
      list = [];
      return;
    }
    const sync = () => {
      list = mgr.getInstalledExtensions();
    };
    sync();
    return mgr.onChange?.(sync);
  });

  async function installFiles(files) {
    if (!manager || !files?.length) return;
    installing = true;
    error = "";
    try {
      for (const file of files) {
        await manager.installExtension(await file.arrayBuffer(), file.name);
      }
    } catch (err) {
      error = err?.message || "Failed to install extension";
    } finally {
      installing = false;
    }
  }

  async function handleFileChange(e) {
    const input = e.currentTarget;
    const files = [...(input.files ?? [])];
    input.value = "";
    await installFiles(files);
  }

  async function handleDrop(e) {
    e.preventDefault();
    dragover = false;
    const files = [...(e.dataTransfer?.files ?? [])];
    await installFiles(files);
  }

  async function toggleEnabled(ext) {
    if (!manager) return;
    error = "";
    try {
      await manager.setExtensionEnabled(ext.id, !ext.enabled);
    } catch (err) {
      error = err?.message || "Failed to update extension";
    }
  }

  async function reloadExtension(id) {
    if (!manager) return;
    error = "";
    try {
      await manager.reloadExtension(id);
    } catch (err) {
      error = err?.message || "Failed to reload extension";
    }
  }

  async function removeExtension(id) {
    if (!manager) return;
    error = "";
    try {
      await manager.uninstallExtension(id);
    } catch (err) {
      error = err?.message || "Failed to remove extension";
    }
  }
</script>

<div
  class="page"
  data-dragover={dragover || undefined}
  ondragover={(e) => {
    e.preventDefault();
    dragover = true;
  }}
  ondragleave={(e) => {
    if (!e.currentTarget.contains(e.relatedTarget)) dragover = false;
  }}
  ondrop={handleDrop}
>
  <input
    bind:this={fileInput}
    type="file"
    accept=".crx,.zip"
    multiple
    onchange={handleFileChange}
    style="display:none"
  />

  <header class="header">
    <div class="header-left">
      <h1>Extensions</h1>
      <span class="count">{list.length}</span>
    </div>

    <div class="header-actions">
      <input
        type="search"
        class="search"
        bind:value={query}
        placeholder="Search extensions"
        aria-label="Search extensions"
      />
      <button type="button" class="btn" onclick={() => openTab(WEBSTORE_URL)}>
        Chrome Web Store ↗
      </button>
      <button
        type="button"
        class="btn primary"
        disabled={installing || !manager}
        onclick={() => fileInput?.click()}
      >
        {installing ? "Installing…" : "Install from file"}
      </button>
    </div>
  </header>

  {#if error}
    <div class="error">
      <span>{error}</span>
      <button type="button" onclick={() => (error = "")} aria-label="Dismiss">
        ✕
      </button>
    </div>
  {/if}

  {#if filtered.length === 0}
    <div class="empty">
      {#if list.length === 0}
        <p class="empty-title">No extensions installed</p>
        <p class="empty-sub">
          Install extensions from the Chrome Web Store or drop a .crx / .zip
          file here.
        </p>
        <div class="empty-actions">
          <button
            type="button"
            class="btn primary"
            onclick={() => openTab(WEBSTORE_URL)}
          >
            Open Chrome Web Store ↗
          </button>
          <button
            type="button"
            class="btn"
            disabled={installing || !manager}
            onclick={() => fileInput?.click()}
          >
            Install from file
          </button>
        </div>
      {:else}
        <p class="empty-title">No matching extensions</p>
        <p class="empty-sub">No installed extensions match "{query}".</p>
      {/if}
    </div>
  {:else}
    <div class="grid">
      {#each filtered as ext (ext.id)}
        <article class="card" data-disabled={!ext.enabled || undefined}>
          <div class="card-top">
            <div class="icon">
              {#if ext.iconUrl}
                <img src={ext.iconUrl} alt="" />
              {:else}
                <span>🧩</span>
              {/if}
            </div>

            <div class="meta">
              <div class="name-row">
                <h2>{ext.name || ext.id}</h2>
                {#if ext.version}
                  <span class="version">v{ext.version}</span>
                {/if}
              </div>
              {#if ext.description}
                <p class="desc">{ext.description}</p>
              {/if}
              <div class="id">ID: {ext.id}</div>
            </div>
          </div>

          <div class="card-footer">
            <div class="card-buttons">
              {#if ext.optionsUrl}
                <button
                  type="button"
                  class="btn small"
                  disabled={!ext.enabled}
                  onclick={() => openTab(ext.optionsUrl)}
                >
                  Options
                </button>
              {/if}
              <button
                type="button"
                class="btn small"
                onclick={() => reloadExtension(ext.id)}
              >
                Reload
              </button>
              <button
                type="button"
                class="btn small danger"
                onclick={() => removeExtension(ext.id)}
              >
                Remove
              </button>
            </div>

            <button
              type="button"
              role="switch"
              aria-checked={ext.enabled}
              aria-label={`Toggle ${ext.name || ext.id}`}
              class="switch"
              data-enabled={ext.enabled || undefined}
              onclick={() => toggleEnabled(ext)}
            ></button>
          </div>
        </article>
      {/each}
    </div>
  {/if}
</div>

<style>
  .page {
    min-height: 100%;
    padding: 28px 32px 48px;
    background: #1e1e1e;
    color: #e8eaed;
  }

  .page[data-dragover] {
    outline: 2px dashed #8ab4f8;
    outline-offset: -10px;
  }

  .header {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 16px;
    max-width: 1040px;
    margin: 0 auto 24px;
  }

  .header-left {
    display: flex;
    align-items: center;
    gap: 10px;
  }

  h1 {
    margin: 0;
    font-size: 20px;
    font-weight: 600;
    letter-spacing: -0.01em;
  }

  .count {
    padding: 2px 8px;
    border-radius: 999px;
    background: rgba(255, 255, 255, 0.08);
    color: #9aa0a6;
    font-size: 12px;
    font-variant-numeric: tabular-nums;
  }

  .header-actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
  }

  .search {
    width: 220px;
    height: 32px;
    padding: 0 12px;
    border: 1px solid #3f4043;
    border-radius: 999px;
    background: #282828;
    color: #e8eaed;
    font: inherit;
    outline: none;
  }

  .search::placeholder {
    color: #8e9196;
  }

  .search:focus {
    border-color: #8ab4f8;
  }

  .btn {
    height: 32px;
    padding: 0 12px;
    border: 1px solid #3f4043;
    border-radius: 8px;
    background: #292a2d;
    color: #e8eaed;
    font: inherit;
    cursor: pointer;
  }

  .btn:hover {
    background: #35363a;
  }

  .btn:disabled {
    opacity: 0.4;
    cursor: default;
    pointer-events: none;
  }

  .btn.primary {
    border-color: transparent;
    background: #8ab4f8;
    color: #1e1e1e;
    font-weight: 500;
  }

  .btn.primary:hover {
    background: #a1c2fa;
  }

  .btn.small {
    height: 28px;
    padding: 0 10px;
    font-size: 12px;
  }

  .btn.danger:hover {
    border-color: rgba(242, 139, 130, 0.4);
    background: rgba(242, 139, 130, 0.12);
    color: #f28b82;
  }

  .error {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    max-width: 1040px;
    margin: 0 auto 16px;
    padding: 10px 14px;
    border: 1px solid rgba(242, 139, 130, 0.35);
    border-radius: 10px;
    background: rgba(242, 139, 130, 0.1);
    color: #f28b82;
  }

  .error button {
    border: 0;
    background: transparent;
    color: inherit;
    cursor: pointer;
  }

  .empty {
    max-width: 440px;
    margin: 80px auto;
    text-align: center;
  }

  .empty-title {
    margin: 0 0 6px;
    font-size: 16px;
    font-weight: 600;
  }

  .empty-sub {
    margin: 0 0 18px;
    color: #9aa0a6;
    line-height: 1.5;
  }

  .empty-actions {
    display: flex;
    justify-content: center;
    gap: 8px;
  }

  .grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(320px, 1fr));
    gap: 14px;
    max-width: 1040px;
    margin: 0 auto;
  }

  .card {
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    gap: 14px;
    padding: 16px;
    border: 1px solid #35363a;
    border-radius: 12px;
    background: #292a2d;
  }

  .card[data-disabled] .card-top {
    opacity: 0.55;
  }

  .card-top {
    display: flex;
    align-items: flex-start;
    gap: 12px;
  }

  .icon {
    flex-shrink: 0;
    width: 36px;
    height: 36px;
    border-radius: 8px;
    background: rgba(255, 255, 255, 0.06);
    display: flex;
    align-items: center;
    justify-content: center;
    font-size: 20px;
    overflow: hidden;
  }

  .icon img {
    width: 28px;
    height: 28px;
    object-fit: contain;
  }

  .meta {
    min-width: 0;
    flex: 1;
  }

  .name-row {
    display: flex;
    align-items: baseline;
    gap: 8px;
    margin-bottom: 4px;
  }

  h2 {
    margin: 0;
    font-size: 14px;
    font-weight: 600;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .version {
    flex-shrink: 0;
    color: #9aa0a6;
    font-size: 12px;
  }

  .desc {
    margin: 0 0 8px;
    color: #bdc1c6;
    font-size: 12px;
    line-height: 1.45;
    display: -webkit-box;
    -webkit-line-clamp: 2;
    -webkit-box-orient: vertical;
    overflow: hidden;
  }

  .id {
    color: #80868b;
    font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
    font-size: 11px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .card-footer {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    padding-top: 12px;
    border-top: 1px solid #35363a;
  }

  .card-buttons {
    display: flex;
    align-items: center;
    gap: 6px;
  }

  .switch {
    position: relative;
    flex-shrink: 0;
    width: 34px;
    height: 18px;
    padding: 0;
    border: 0;
    border-radius: 9px;
    background: #5f6368;
    cursor: pointer;
    transition: background 0.15s;
  }

  .switch::after {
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

  .switch[data-enabled] {
    background: #8ab4f8;
  }

  .switch[data-enabled]::after {
    transform: translateX(16px);
  }
</style>
